import type { PosLocalDb } from "@/lib/offline/db";
import { cancelWaitingApiCall, cancelWaitingApiCalls, opIdsIn, type CancelCallResult } from "@/lib/offline/api-call";
import { putSnapshot, getSnapshotRow } from "@/lib/offline/snapshots";
import { API_CALL_KIND, type ApiCallPayload } from "@/lib/offline/snapshot-types";
import { REPAIRS_MIN_ROLE, REPAIRS_REFS_KEY, repairItemKey, opIdOfTemp } from "@/lib/offline/repairs-data";
import type { PendingStore } from "@/lib/offline/repairs-calls";
import type { OutboxOp } from "@/lib/offline/types";

/**
 * The parts of the repairs writes that need the till's database: finding the operations still waiting, cancelling one that has
 * not been sent, and making sure the places a patch writes into exist (a patch never creates a snapshot).
 */

const isRepairPath = (p: string) => p === "/pos/repairs" || p.startsWith("/pos/repairs/");

/** The `api.call` operations on repairs that are still waiting, oldest first. */
export async function pendingRepairOps(db: PosLocalDb): Promise<OutboxOp[]> {
  return db.outbox
    .where("kind")
    .equals(API_CALL_KIND)
    .filter((o) => o.status === "pending" && isRepairPath((o.payload as ApiCallPayload).path))
    .sortBy("seq");
}

/** Their ids (a part added offline can be removed only while its operation is in this set). */
export async function pendingRepairOpIds(db: PosLocalDb): Promise<string[]> {
  return (await pendingRepairOps(db)).map((o) => o.opId);
}

/** New stores that waiting purchases will create (a later purchase to the same store reuses that result instead of making a twin). */
export async function pendingNewStores(db: PosLocalDb): Promise<PendingStore[]> {
  const out: PendingStore[] = [];
  for (const o of await pendingRepairOps(db)) {
    const p = o.payload as ApiCallPayload;
    const name = p.method === "POST" && p.path === "/pos/repairs/purchases" ? (p.body as { new_store_name?: unknown } | undefined)?.new_store_name : undefined;
    if (typeof name === "string" && name.trim()) out.push({ opId: o.opId, name });
  }
  return out;
}

/** Customers made on this till and not yet sent: the server does not know their ids, so a ticket must carry name + phone instead. */
export async function pendingCustomerIds(db: PosLocalDb): Promise<Set<string>> {
  const ops = await db.outbox
    .where("kind")
    .equals("customer.create")
    .filter((o) => o.status === "pending")
    .toArray();
  return new Set(ops.map((o) => (o.payload as { customer_id?: string }).customer_id).filter((x): x is string => typeof x === "string"));
}

/** Make sure `repairs.refs` exists so the provisional-reference patch has somewhere to land. */
export async function ensureRefsSnapshot(db: PosLocalDb): Promise<void> {
  if (!(await getSnapshotRow(db, REPAIRS_REFS_KEY))) await putSnapshot(db, REPAIRS_REFS_KEY, {}, { minRole: REPAIRS_MIN_ROLE });
}

/** The waiting operations (transitively) that use this operation's result, oldest first. */
export async function dependentsOf(db: PosLocalDb, opId: string): Promise<OutboxOp[]> {
  const waiting = await db.outbox.where("kind").equals(API_CALL_KIND).filter((o) => o.status === "pending").sortBy("seq");
  const ids = new Set([opId]);
  const out: OutboxOp[] = [];
  let grew = true;
  while (grew) {
    grew = false;
    for (const o of waiting) {
      if (ids.has(o.opId)) continue;
      if (opIdsIn(o.payload).some((id) => ids.has(id)) || (o.needs ?? []).some((id) => ids.has(id))) {
        ids.add(o.opId);
        out.push(o);
        grew = true;
      }
    }
  }
  return out.sort((a, b) => a.seq - b.seq);
}

/** What cancelling a waiting call answers. `sending` = it was already handed to a push (it may be on Blink): try again in a moment. */
export type CancelOutcome = "cancelled" | "not_waiting" | "has_dependents" | "sending";

const outcomeOf = (r: CancelCallResult): CancelOutcome => (r.ok ? "cancelled" : r.reason === "not_found" ? "not_waiting" : r.reason);

/**
 * Take back an operation that has NOT been sent (the change was made on this till and never reached Blink): its record and its
 * optimistic patches go, so every page stops showing them. Refused when it is not waiting any more, another waiting operation uses
 * its result (then removing it would leave that one pointing at nothing), or the engine already took it for a push (`sending`:
 * Blink may have applied it, so deleting it here would leave a ghost ticket / a part taken from stock / a supplier debt).
 * One transaction with the engine's "being sent" mark: see `cancelWaitingApiCall`.
 */
export async function cancelPendingCall(db: PosLocalDb, opId: string): Promise<CancelOutcome> {
  return outcomeOf(await cancelWaitingApiCall(db, opId));
}

/** What may ride along when a ticket made offline is deleted before it was ever sent: notes, status, parts, edits (no money, no purchases). */
const SAFE_FOLLOW_UP = (tempId: string) => new RegExp(`^/pos/repairs/\\{\\{op:${opIdOfTemp(tempId)}:job_id\\}\\}(/status|/events|/notified|/parts)?$`);

/**
 * Delete a ticket that exists only on this till: cancel the operation that creates it and the waiting follow-ups on it
 * (status changes, notes, parts, edits), then drop its seeded snapshot. Nothing is sent, so no ticket number is used up.
 * Refused when something that moves money or links elsewhere (a deposit, a collect, a warranty ticket, a purchase fitted to it) waits behind it,
 * and when the creating call is already being sent (`sending`). All of it in one transaction (`cancelWaitingApiCalls`).
 */
export async function cancelOfflineTicket(db: PosLocalDb, tempId: string): Promise<CancelOutcome> {
  const root = opIdOfTemp(tempId);
  const op = await db.outbox.get(root);
  if (!op || op.kind !== API_CALL_KIND || op.status !== "pending") return "not_waiting";
  const dependents = await dependentsOf(db, root);
  const safe = SAFE_FOLLOW_UP(tempId);
  if (dependents.some((d) => !safe.test((d.payload as ApiCallPayload).path))) return "has_dependents";
  const result = outcomeOf(await cancelWaitingApiCalls(db, [root, ...dependents.map((d) => d.opId)]));
  if (result === "cancelled") await db.snapshots.delete(repairItemKey(tempId));
  return result;
}
