import Dexie from "dexie";

import { getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import { CREATE_KINDS, capNeeds, computeNeeds, opRefs } from "@/lib/offline/op-links";
import type { Access } from "@/lib/offline/roles";
import type { ApiLabel } from "@/lib/offline/snapshot-types";
import type { OutboxOp, SyncLimits, UndoPlan, WireResult } from "@/lib/offline/types";
import { assertNotBlocked } from "@/lib/offline/offline-blocked";
import { nextClockSeen, offlineView } from "@/lib/offline/offline-state";

export interface EnqueueInput {
  kind: string;
  payload: unknown;
  /**
   * Shows the change on this till at once (writes to the local tables). Runs in the SAME
   * transaction as the queue insert: either both are saved or neither.
   * Only touch `db` tables inside; do not await anything else (fetch, timers) or IndexedDB ends the transaction.
   */
  apply?: () => Promise<void>;
  /** Use this id for the operation (a sale uses its own id, so history can find its sync state). */
  opId?: string;
  /** Who is unlocked on the till right now (null = the owner). */
  staffId?: string | null;
  /** How to take the local effect back if the server refuses it (catalog kinds; run by effects.ts `undoRefused`). */
  undo?: UndoPlan;
  /** `api.call` only: the sentence the sync centre shows. */
  label?: ApiLabel;
  /** `api.call` only: who may see what the change says (see `OutboxOp.minRole`). */
  minRole?: Access;
  /** Extra operations (by id) this one waits for, besides the ones found from its payload (`api.call` with `{{op:…}}` tokens). Only still-waiting ones matter. */
  needs?: string[];
}

/** Queue a change. Returns as soon as it is safely stored; the sync engine sends it. */
export async function enqueue(db: PosLocalDb, input: EnqueueInput, now: () => Date = () => new Date()): Promise<OutboxOp> {
  return db.transaction("rw", db.tables, async () => {
    // Offline too long: refuse before anything is written (the transaction ends with nothing saved).
    const at = now();
    const clockSeenAt = (await getMeta<string>(db, "clockSeenAt")) ?? null;
    assertNotBlocked(
      offlineView({ lastSyncAt: (await getMeta<string>(db, "lastSyncAt")) ?? null, clockSeenAt, now: at, limits: (await getMeta<SyncLimits>(db, "limits")) ?? null, pending: 0, online: false })
    );
    const seen = nextClockSeen(clockSeenAt, at);
    if (seen) await setMeta(db, "clockSeenAt", seen);
    const seq = ((await getMeta<number>(db, "seq")) ?? 0) + 1;
    await setMeta(db, "seq", seq);
    // Depends on whoever is still waiting to create an id this operation uses (a product made offline).
    const found = opRefs(input.kind, input.payload).length
      ? computeNeeds(await db.outbox.where("kind").anyOf(CREATE_KINDS).filter((o) => o.status === "pending").sortBy("seq"), input.kind, input.payload)
      : [];
    const needs = input.needs?.length ? capNeeds([...new Set([...found, ...input.needs])]) : found;
    const op: OutboxOp = {
      opId: input.opId ?? crypto.randomUUID(),
      seq,
      kind: input.kind,
      payload: input.payload,
      occurredAt: now().toISOString(),
      status: "pending",
      attempts: 0,
      error: null,
      code: null,
      result: null,
      syncedAt: null,
      staffId: input.staffId ?? null,
      needs,
      undo: input.undo ?? null,
      ...(input.label ? { label: input.label } : {}),
      ...(input.minRole ? { minRole: input.minRole } : {}),
    };
    await db.outbox.add(op);
    if (input.apply) await input.apply();
    return op;
  });
}

/** Waiting operations, oldest first. */
export function pendingOps(db: PosLocalDb, limit = 50): Promise<OutboxOp[]> {
  return db.outbox.where("[status+seq]").between(["pending", Dexie.minKey], ["pending", Dexie.maxKey]).limit(limit).toArray();
}

/**
 * The engine takes these operations for a push: in ONE transaction each still-waiting one is marked `sendingAt`, and the ones
 * that were cancelled / settled meanwhile are left out. A cancel (`cancelWaitingApiCall`) is a transaction on the same table, so
 * either it deleted the operation before this (it is not sent) or it sees the mark (it refuses): the two can never cross.
 */
export async function markSending(db: PosLocalDb, ops: OutboxOp[], now: () => Date = () => new Date()): Promise<OutboxOp[]> {
  if (!ops.length) return [];
  return db.transaction("rw", db.outbox, async () => {
    const at = now().toISOString();
    const out: OutboxOp[] = [];
    for (const o of ops) {
      const cur = await db.outbox.get(o.opId);
      if (!cur || cur.status !== "pending") continue;
      const sendingAt = cur.sendingAt ?? at;
      if (!cur.sendingAt) await db.outbox.update(o.opId, { sendingAt });
      out.push({ ...cur, sendingAt });
    }
    return out;
  });
}

export function pendingCount(db: PosLocalDb): Promise<number> {
  return db.outbox.where("status").equals("pending").count();
}

export async function oldestPendingAt(db: PosLocalDb): Promise<string | null> {
  return (await pendingOps(db, 1))[0]?.occurredAt ?? null;
}

/**
 * Store the server's answers. Returns how many operations are now settled (not `retry`) and the ones that
 * just became `rejected` (the caller undoes their local effect) or `review` (a delete the server skipped is put back).
 */
export async function applyResultsDetailed(
  db: PosLocalDb,
  results: WireResult[],
  now: () => Date = () => new Date()
): Promise<{ settled: number; rejected: OutboxOp[]; reviewed: OutboxOp[]; applied: OutboxOp[] }> {
  return db.transaction("rw", db.outbox, async () => {
    let settled = 0;
    const rejected: OutboxOp[] = [];
    const reviewed: OutboxOp[] = [];
    const applied: OutboxOp[] = [];
    for (const r of results) {
      const op = await db.outbox.get(r.op_id);
      if (!op || op.status !== "pending") continue;
      if (r.status === "retry") {
        // The server did not apply it: it is no longer "being sent".
        await db.outbox.update(r.op_id, { attempts: op.attempts + 1, sendingAt: null });
        continue;
      }
      const patch = { status: r.status, result: r.result ?? null, error: r.error ?? null, code: r.code ?? null, syncedAt: now().toISOString() };
      await db.outbox.update(r.op_id, patch);
      if (r.status === "rejected") rejected.push({ ...op, ...patch });
      else if (r.status === "review") reviewed.push({ ...op, ...patch });
      // A write-off with nothing to forgive may come back applied (an info item): its local row must still go.
      else if (op.kind === "customer.writeoff" && r.result && (r.result as { payment_id?: unknown }).payment_id == null) reviewed.push({ ...op, ...patch });
      if (r.status === "applied") applied.push({ ...op, ...patch });
      settled++;
    }
    return { settled, rejected, reviewed, applied };
  });
}

/** Store the server's answers. Returns how many operations are now settled (not `retry`). */
export async function applyResults(db: PosLocalDb, results: WireResult[], now: () => Date = () => new Date()): Promise<number> {
  return (await applyResultsDetailed(db, results, now)).settled;
}

/** Keep the queue small: drop applied operations beyond the newest `keep`. Review/rejected ones stay. */
export async function pruneApplied(db: PosLocalDb, keep = 500): Promise<void> {
  const applied = await db.outbox.where("status").equals("applied").sortBy("seq");
  const extra = applied.slice(0, Math.max(0, applied.length - keep)).map((o) => o.opId);
  if (extra.length) {
    await db.outbox.bulkDelete(extra);
    await db.meta.bulkDelete(extra.map((id) => `fx:${id}`));
  }
}
