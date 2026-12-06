import type { PosLocalDb } from "@/lib/offline/db";
import { fxKey, saveFx, type Fx } from "@/lib/offline/effects";
import { isOfflineBlocked } from "@/lib/offline/offline-blocked";
import { enqueue, type EnqueueInput } from "@/lib/offline/outbox";
import { canSee, type Access } from "@/lib/offline/roles";
import { API_CALL_KIND, type ApiCallPayload, type ApiLabel, type ApiMethod, type SnapFx, type SnapPatch } from "@/lib/offline/snapshot-types";
import { bakePatches, invalidateSnapshots, isNetworkError, replaceIds, replaceTempIds } from "@/lib/offline/snapshots";
import type { OutboxOp } from "@/lib/offline/types";

/**
 * Queued writes for pages converted to work offline: ONE generic operation kind, `api.call`, that replays a Blink API call
 * (`{ method, path, body }`) when the till is back online. See `docs/offline-page-recipe.md`.
 *
 * Server contract (built in parallel; coded against exactly this):
 *  - op kind `api.call`, payload `{ method: "POST"|"PUT"|"PATCH"|"DELETE", path: "/pos/…", body?: unknown }`
 *  - `applied` with `result` = the endpoint's JSON; `rejected` with `code` = the endpoint's own code, `http_<status>`,
 *    `api_call_not_allowed` or `dependency_failed`, plus `error` text; transient failures are retried by the engine.
 *  - a later op may use the token `{{op:<op_id>:<field>}}` (dot path into that earlier op's result) in `path` or any string
 *    of `body`; if that earlier op was not applied the later one is rejected with `dependency_failed`.
 */

/** The token for a field of an earlier `api.call` op's result. Exact format required by the server. */
export const opRef = (opId: string, field: string): string => `{{op:${opId}:${field}}}`;

const TOKEN = /\{\{op:([^:}]+):[^}]*\}\}/g;
/** Op ids named by `{{op:…}}` tokens anywhere in a value. */
export function opIdsIn(value: unknown): string[] {
  const found = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string") for (const m of v.matchAll(TOKEN)) found.add(m[1]);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(value);
  return [...found];
}

/** A local id for a record created offline. Replaced by the real id (in snapshots) once the creating operation is applied. */
export const newTempId = (): string => `tmp_${crypto.randomUUID()}`;
export const isTempId = (id: unknown): boolean => typeof id === "string" && id.startsWith("tmp_");

/** Dot path into a value (`"id"`, `"repair.id"`). */
export function getPath(value: unknown, path: string): unknown {
  let cur: unknown = value;
  for (const part of path.split(".").filter(Boolean)) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** The text for a label: its translation, or the plain sentence. `t` is react-i18next's. */
export function labelText(label: ApiLabel | undefined, t: (key: string, opts?: Record<string, unknown>) => string, fallback = ""): string {
  if (!label) return fallback;
  return typeof label === "string" ? label : t(label.key, label.params);
}

/** First path segment after an optional `/pos`: the resource a call is about (`/pos/settings` and `/pos/settings/x` -> `settings`). */
const resourceOf = (path: string): string => path.split("?")[0].split("/").filter(Boolean).filter((s, i) => !(i === 0 && s === "pos"))[0] ?? "";

/** Waiting `api.call` operations about the same resource: while there are any, a new call is queued behind them to keep the order. */
export async function relatedPending(db: PosLocalDb, path: string): Promise<OutboxOp[]> {
  const resource = resourceOf(path);
  return db.outbox
    .where("kind")
    .equals(API_CALL_KIND)
    .filter((o) => o.status === "pending" && resourceOf((o.payload as ApiCallPayload).path) === resource)
    .toArray();
}

export interface QueueApiCallInput {
  method: ApiMethod;
  /** `/pos/…` (the endpoints the server allows). May contain `opRef(...)` tokens. */
  path: string;
  body?: unknown;
  /** The sentence the sync centre shows for this change. Plain text, or `{ key, params }` (translated when shown, follows the language). */
  label: ApiLabel;
  /**
   * What the page does TODAY when online (its server action). Online with nothing related waiting, it is called and its
   * answer returned unchanged; offline (or a network failure) the call is queued instead. Without `direct`, the call is always queued
   * (and sent at once when online).
   */
  direct?: () => Promise<unknown>;
  /** Local change shown at once (see `SnapPatch`): applied on top of the stored snapshots while the call waits, dropped if it is refused. */
  optimistic?: SnapPatch[];
  /** Snapshot key prefixes to refetch once the call is settled. Defaults to the keys the optimistic patches touch. */
  invalidates?: string[];
  /**
   * Key prefixes to refetch only when the call was QUEUED and then settled (not after a direct online call, whose patches are already the truth).
   * For counters: a fetch that lands between "Blink applied it" and "settled" already has the change, and baking the patch again would count it twice.
   */
  invalidatesWhenQueued?: string[];
  /** Temp ids this call creates (put `newTempId()` in the optimistic rows) -> the field of the server's result holding the real id. */
  tempIds?: Record<string, string>;
  /** Who may see the data the patches carry (default "owner": the safest). */
  minRole?: Access;
  /** Use this op id (so the caller can build `opRef`s before queuing). */
  opId?: string;
  /**
   * Snapshot keys this call SEEDS itself (a temp record a create shows before it exists, e.g. `repairs.item.tmp_<uuid>`; write them with
   * `putSnapshot`). They are stored with the op and DELETED when it is cancelled (`cancelWaitingApiCall`) or when it was refused and the
   * refusal is dismissed. While it is refused and not dismissed they stay (`refusedCallForKey` tells the page to show "refused").
   * A key that mentions a temp id is renamed when the create is applied (the seed becomes the real record).
   */
  seeds?: string[];
  /**
   * Waiting operations (by id) this call must come after, besides the ones named by its `{{op:…}}` tokens (e.g. earlier changes on the same
   * ticket, or the `customer.create` of a customer made on this till). Written in the SAME transaction as the enqueue, so the call is never
   * visible in the outbox (or sent) without them: if one of them is refused, this one is refused too instead of being replayed alone.
   * Ids that are not waiting any more are ignored.
   */
  needs?: string[];
}

export type QueueApiCallResult =
  /** Done online through `direct`: `result` is its answer. `ref(field)` is the real value of a field. */
  | { status: "done"; result: unknown; ref: (field: string) => string | undefined }
  /** Saved on this PC and waiting to be sent. `ref(field)` is the `{{op:…}}` token for a follow-up call. */
  | { status: "queued"; opId: string; ref: (field: string) => string }
  /** `direct` answered with an error (the server said no): nothing was queued. */
  | { status: "failed"; error: string; code?: string };

export interface ApiCallEnv {
  /** null = this browser cannot keep the till's data: only the online direct path works. */
  db: PosLocalDb | null;
  /** True when Blink was reached (`state.connectivity === "online"`). */
  online: boolean;
  /** Who is unlocked on the till (null = the owner). */
  staffId: string | null;
  /** Ask the engine to send now (after queuing). */
  syncNow?: () => void;
  now?: () => Date;
}

const defaultInvalidates = (patches: SnapPatch[]): string[] => [...new Set(patches.map((p) => p.key.replace(/\*$/, "")))];

const failureOf = (res: unknown): { error: string; code?: string } | null =>
  res && typeof res === "object" && typeof (res as { error?: unknown }).error === "string" ? { error: (res as { error: string }).error, code: (res as { code?: string }).code } : null;

/**
 * The one way an offline-capable page writes through the API.
 *  1. ONLINE and nothing related waiting, and `direct` given: call it. Success -> the optimistic patches are written into the
 *     snapshots and the `invalidates` keys refetch; the page behaves exactly as before.
 *  2. OFFLINE, a network failure, related work waiting, or no `direct`: enqueue an `api.call` op (label, optimistic patches
 *     kept as `fx:<opId>` data) and return `queued`. The page shows the change (snapshots are read with waiting patches on top).
 * Rejections later show in the sync centre with the server's reason, Dismiss and Try again.
 */
export async function queueApiCall(env: ApiCallEnv, input: QueueApiCallInput): Promise<QueueApiCallResult> {
  const { db } = env;
  const patches = input.optimistic ?? [];
  const invalidates = input.invalidates ?? defaultInvalidates(patches);
  const waiting = db && env.online ? (await relatedPending(db, input.path)).length > 0 : false;

  if (env.online && input.direct && !waiting) {
    try {
      const res = await input.direct();
      const fail = failureOf(res);
      if (!fail) {
        if (db) {
          try {
            await bakePatches(db, patches);
            await invalidateSnapshots(db, invalidates, env.now);
          } catch {
            // The snapshot copy is a convenience; the write itself succeeded.
          }
        }
        return { status: "done", result: res, ref: (field) => String(getPath(res, field) ?? "") || undefined };
      }
      // The server said no (validation, forbidden…): that is an answer, not an outage. Only a network failure is queued.
      if (!isNetworkError({ message: fail.error, code: fail.code, network: fail.code === "network" })) return { status: "failed", ...fail };
    } catch (e) {
      if (!isNetworkError(e)) return { status: "failed", error: e instanceof Error ? e.message : "Request failed." };
    }
  }

  if (!db) return { status: "failed", error: "This browser cannot keep changes while offline.", code: "no_storage" };
  const opId = input.opId ?? crypto.randomUUID();
  const payload: ApiCallPayload = { method: input.method, path: input.path, ...(input.body !== undefined ? { body: input.body } : {}) };
  // Waiting operations of ANY kind can be needed (a `customer.create`), so the wanted ids are checked against every waiting one.
  const pending = new Set((await db.outbox.where("status").equals("pending").primaryKeys()) as string[]);
  const needs = [...new Set([...opIdsIn(payload), ...(input.needs ?? [])])].filter((id) => id !== opId && pending.has(id));
  const snap: SnapFx = { patches, invalidates: [...new Set([...invalidates, ...(input.invalidatesWhenQueued ?? [])])], minRole: input.minRole ?? "owner", ...(input.tempIds ? { tempIds: input.tempIds } : {}), ...(input.seeds?.length ? { seeds: input.seeds } : {}) };
  try {
    await enqueue(
    db,
    {
      kind: API_CALL_KIND,
      payload,
      opId,
      staffId: env.staffId,
      label: input.label,
      minRole: snap.minRole,
      needs,
      apply: async () => {
        await saveFx(db, opId, { snap } satisfies Fx);
      },
    },
    env.now
    );
  } catch (e) {
    // Offline past the stop-selling limit: `enqueue` refused before anything was saved.
    if (isOfflineBlocked(e)) return { status: "failed", error: "Offline for too long: connect to the internet first.", code: "offline_blocked" };
    throw e;
  }
  env.syncNow?.();
  return { status: "queued", opId, ref: (field) => opRef(opId, field) };
}

// ─── After the server answered (called by the engine) ───

const loadSnap = async (db: PosLocalDb, opId: string): Promise<SnapFx | undefined> => ((await db.meta.get(fxKey(opId)))?.value as Fx | undefined)?.snap;

/**
 * The server answered some `api.call` operations. Applied: bake their patches into the stored snapshots (so the change stays
 * visible), swap temp ids for the real ones (snapshots, and the waiting operations that mention them), refetch the touched
 * keys, forget the saved patches. Refused: the change simply stops being shown (patches only count while the operation waits);
 * the touched keys refetch so the page shows the truth; the saved patches are kept so "Try again" can re-apply them.
 */
export async function settleApiCalls(db: PosLocalDb, applied: OutboxOp[], rejected: OutboxOp[], now?: () => Date): Promise<void> {
  const calls = (ops: OutboxOp[]) => ops.filter((o) => o.kind === API_CALL_KIND).sort((a, b) => a.seq - b.seq);
  for (const op of calls(applied)) {
    // One transaction per call, and the saved `fx:` is deleted last INSIDE it: either everything for this call happened or nothing did,
    // so `settlePendingApplied` can safely run it again after a failure (an `inc` patch is never baked twice).
    await db.transaction("rw", db.tables, async () => {
      const snap = await loadSnap(db, op.opId);
      if (!snap) return;
      const map: Record<string, string> = {};
      for (const [temp, field] of Object.entries(snap.tempIds ?? {})) {
        const real = getPath(op.result, field);
        if (typeof real === "string" && real) map[temp] = real;
      }
      await bakePatches(db, snap.patches, map);
      await replaceTempIds(db, map);
      if (Object.keys(map).length) await rewriteWaiting(db, map);
      await invalidateSnapshots(db, snap.invalidates.map((p) => replaceIds(p, map)), now);
      await db.meta.delete(fxKey(op.opId));
    });
  }
  for (const op of calls(rejected)) {
    const snap = await loadSnap(db, op.opId);
    if (snap) await invalidateSnapshots(db, snap.invalidates, now);
  }
}

/**
 * Applied `api.call` operations whose saved effect (`fx:`) is still there were not settled (the app closed, or settling threw).
 * Settle them now. Idempotent (see `settleApiCalls`); the engine calls it at the start of every round. Returns how many.
 */
export async function settlePendingApplied(db: PosLocalDb, now?: () => Date): Promise<number> {
  const applied = await db.outbox.where("kind").equals(API_CALL_KIND).filter((o) => o.status === "applied").toArray();
  const todo: OutboxOp[] = [];
  for (const op of applied) if (await db.meta.get(fxKey(op.opId))) todo.push(op);
  if (todo.length) await settleApiCalls(db, todo, [], now);
  return todo.length;
}

/** Waiting operations that still carry a temp id (in their call or their patches) get the real one. */
async function rewriteWaiting(db: PosLocalDb, map: Record<string, string>): Promise<void> {
  for (const op of await db.outbox.where("status").equals("pending").toArray()) {
    if (op.kind !== API_CALL_KIND) continue;
    const payload = replaceIds(op.payload, map);
    if (JSON.stringify(payload) !== JSON.stringify(op.payload)) await db.outbox.update(op.opId, { payload });
    const fx = (await db.meta.get(fxKey(op.opId)))?.value as Fx | undefined;
    if (fx?.snap) {
      const snap = replaceIds(fx.snap, map);
      if (JSON.stringify(snap) !== JSON.stringify(fx.snap)) await db.meta.put({ key: fxKey(op.opId), value: { ...fx, snap } });
    }
  }
}

// ─── Sync centre actions on refused calls ───

/** Dismiss: forget a refused call, its saved patches and the snapshots it seeded (a temp record that never existed on Blink). */
export async function dismissApiCall(db: PosLocalDb, opId: string): Promise<boolean> {
  return db.transaction("rw", [db.outbox, db.meta, db.snapshots], async () => {
    const op = await db.outbox.get(opId);
    if (!op || op.kind !== API_CALL_KIND || op.status !== "rejected") return false;
    const snap = await loadSnap(db, opId);
    if (snap?.seeds?.length) await db.snapshots.bulkDelete(snap.seeds);
    await db.outbox.delete(opId);
    await db.meta.delete(fxKey(opId));
    return true;
  });
}

/** The refused (and not dismissed) call that seeded this snapshot key, if any: a page showing a temp record can say "Blink refused this". */
export async function refusedCallForKey(db: PosLocalDb, key: string): Promise<{ opId: string; error: string | null; code: string | null; label?: ApiLabel } | null> {
  const rejected = await db.outbox.where("kind").equals(API_CALL_KIND).filter((o) => o.status === "rejected").toArray();
  for (const op of rejected) {
    if ((await loadSnap(db, op.opId))?.seeds?.includes(key)) return { opId: op.opId, error: op.error, code: op.code, label: op.label };
  }
  return null;
}

// ─── Cancelling a waiting call ───

/** Why a waiting call could not be cancelled. `sending` = it was handed to a push and may already be on Blink: try again in a moment (it settles, then it is a normal record). */
export type CancelCallResult = { ok: true; seeds: string[] } | { ok: false; reason: "not_found" | "not_waiting" | "sending" | "has_dependents" };

/**
 * Cancel waiting `api.call` operations that have NOT been sent: their records, saved patches and seeded snapshots go, so every page
 * stops showing them. All or nothing, in ONE transaction that also reads the engine's `sendingAt` mark (set in the transaction in
 * which a push takes the op, see `markSending`), so a cancel and a push can never both win:
 *  - `not_found`   no such call (or not an `api.call`)
 *  - `not_waiting` already settled (applied / refused / reviewed): it is a normal record now
 *  - `sending`     handed to a push: it may be on Blink already
 *  - `has_dependents` another waiting call (not in `opIds`) uses its result (`{{op:...}}`) or waits for it
 */
export async function cancelWaitingApiCalls(db: PosLocalDb, opIds: string[]): Promise<CancelCallResult> {
  return db.transaction("rw", [db.outbox, db.meta, db.snapshots], async (): Promise<CancelCallResult> => {
    const ids = new Set(opIds);
    for (const id of ids) {
      const op = await db.outbox.get(id);
      if (!op || op.kind !== API_CALL_KIND) return { ok: false, reason: "not_found" };
      if (op.status !== "pending") return { ok: false, reason: "not_waiting" };
      if (op.sendingAt) return { ok: false, reason: "sending" };
    }
    const others = await db.outbox.where("kind").equals(API_CALL_KIND).filter((o) => o.status === "pending" && !ids.has(o.opId)).toArray();
    if (others.some((o) => opIdsIn(o.payload).some((id) => ids.has(id)) || (o.needs ?? []).some((id) => ids.has(id)))) return { ok: false, reason: "has_dependents" };
    const seeds: string[] = [];
    for (const id of ids) {
      const snap = await loadSnap(db, id);
      if (snap?.seeds?.length) seeds.push(...snap.seeds);
      await db.outbox.delete(id);
      await db.meta.delete(fxKey(id));
    }
    if (seeds.length) await db.snapshots.bulkDelete(seeds);
    return { ok: true, seeds };
  });
}

/** `cancelWaitingApiCalls` for one call. */
export const cancelWaitingApiCall = (db: PosLocalDb, opId: string): Promise<CancelCallResult> => cancelWaitingApiCalls(db, [opId]);

// ─── Try again ───

const retrying = new Set<string>();

/**
 * Try again: queue a refused call anew under a NEW op id (the server remembers the old id's answer). Calls that were refused only
 * because they used this one's result (`dependency_failed`) are queued again after it, their `{{op:…}}` tokens pointing at the new id.
 * The saved optimistic patches are re-applied. Returns the new op ids (the first is the call itself); [] when there was nothing to retry
 * (already retried, not refused, or the till is offline past its limit). ONE transaction (all re-queued and the old ones removed, or
 * nothing), and a second press while the first runs is ignored: a double click cannot queue it twice.
 */
export async function retryApiCall(db: PosLocalDb, opId: string, now?: () => Date): Promise<string[]> {
  if (retrying.has(opId)) return [];
  retrying.add(opId);
  try {
    return await db.transaction("rw", db.tables, async () => {
      const root = await db.outbox.get(opId);
      if (!root || root.kind !== API_CALL_KIND || root.status !== "rejected") return [];
      const group: OutboxOp[] = [root];
      const ids = new Set([root.opId]);
      const later = (await db.outbox.where("kind").equals(API_CALL_KIND).filter((o) => o.status === "rejected" && o.code === "dependency_failed" && o.seq > root.seq).sortBy("seq")) as OutboxOp[];
      for (const o of later) {
        if (opIdsIn(o.payload).some((id) => ids.has(id))) {
          group.push(o);
          ids.add(o.opId);
        }
      }
      const idMap: Record<string, string> = Object.fromEntries(group.map((o) => [o.opId, crypto.randomUUID()]));
      for (const old of group) {
        const snap = await loadSnap(db, old.opId);
        const payload = replaceIds(old.payload, idMap) as ApiCallPayload;
        const pending = new Set((await db.outbox.where("kind").equals(API_CALL_KIND).filter((o) => o.status === "pending").primaryKeys()) as string[]);
        const input: EnqueueInput = {
          kind: API_CALL_KIND,
          payload,
          opId: idMap[old.opId],
          staffId: old.staffId,
          label: old.label,
          minRole: old.minRole,
          needs: opIdsIn(payload).filter((id) => pending.has(id)),
          apply: async () => {
            if (snap) await saveFx(db, idMap[old.opId], { snap });
          },
        };
        await enqueue(db, input, now);
        await db.outbox.delete(old.opId);
        await db.meta.delete(fxKey(old.opId));
      }
      return group.map((o) => idMap[o.opId]);
    });
  } catch (e) {
    // Offline past the stop-selling limit: nothing was changed (the transaction rolled back); the sync centre keeps the refused call.
    if (isOfflineBlocked(e)) return [];
    throw e;
  } finally {
    retrying.delete(opId);
  }
}

/**
 * May the acting role read what this queued call says (its label, amounts, the server's reason) and Dismiss / Try again it?
 * An `api.call` carries a `minRole` (who may see the data it changes; default owner). Roles below it get a neutral line, and no buttons,
 * unless it was their own call (`staffId` = the unlocked staff member who made it). Other kinds of operation are not covered here.
 */
export function canSeeApiCall(op: Pick<OutboxOp, "kind" | "minRole" | "staffId">, role: string | null | undefined, staffId: string | null | undefined): boolean {
  if (op.kind !== API_CALL_KIND) return true;
  if (canSee(role, op.minRole ?? "owner")) return true;
  return !!op.staffId && op.staffId === staffId;
}

/** The reason the sync centre shows for a refused call: a known code gets a friendly line (translation key), anything else the server's own text. */
export function apiCallReasonKey(code: string | null | undefined): string | null {
  if (code === "api_call_not_allowed") return "sync.apiCall.reason.not_allowed";
  if (code === "dependency_failed") return "sync.apiCall.reason.dependency_failed";
  if (code === "repair_credit_exceeded") return "sync.apiCall.reason.repair_credit_exceeded";
  return null;
}

