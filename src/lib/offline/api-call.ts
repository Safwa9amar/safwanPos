import type { PosLocalDb } from "@/lib/offline/db";
import { fxKey, saveFx, type Fx } from "@/lib/offline/effects";
import { isOfflineBlocked } from "@/lib/offline/offline-blocked";
import { enqueue, type EnqueueInput } from "@/lib/offline/outbox";
import type { Access } from "@/lib/offline/roles";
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
  /** Temp ids this call creates (put `newTempId()` in the optimistic rows) -> the field of the server's result holding the real id. */
  tempIds?: Record<string, string>;
  /** Who may see the data the patches carry (default "owner": the safest). */
  minRole?: Access;
  /** Use this op id (so the caller can build `opRef`s before queuing). */
  opId?: string;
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
  const pending = new Set((await db.outbox.where("kind").equals(API_CALL_KIND).filter((o) => o.status === "pending").primaryKeys()) as string[]);
  const snap: SnapFx = { patches, invalidates, minRole: input.minRole ?? "owner", ...(input.tempIds ? { tempIds: input.tempIds } : {}) };
  try {
    await enqueue(
    db,
    {
      kind: API_CALL_KIND,
      payload,
      opId,
      staffId: env.staffId,
      label: input.label,
      needs: opIdsIn(payload).filter((id) => pending.has(id)),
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
    const snap = await loadSnap(db, op.opId);
    const map: Record<string, string> = {};
    for (const [temp, field] of Object.entries(snap?.tempIds ?? {})) {
      const real = getPath(op.result, field);
      if (typeof real === "string" && real) map[temp] = real;
    }
    if (snap) {
      await bakePatches(db, snap.patches, map);
      await replaceTempIds(db, map);
    }
    if (Object.keys(map).length) await rewriteWaiting(db, map);
    await invalidateSnapshots(db, snap ? snap.invalidates.map((p) => replaceIds(p, map)) : [], now);
    await db.meta.delete(fxKey(op.opId));
  }
  for (const op of calls(rejected)) {
    const snap = await loadSnap(db, op.opId);
    if (snap) await invalidateSnapshots(db, snap.invalidates, now);
  }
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

/** Dismiss: forget a refused call (and its saved patches). */
export async function dismissApiCall(db: PosLocalDb, opId: string): Promise<boolean> {
  const op = await db.outbox.get(opId);
  if (!op || op.kind !== API_CALL_KIND || op.status !== "rejected") return false;
  await db.transaction("rw", [db.outbox, db.meta], async () => {
    await db.outbox.delete(opId);
    await db.meta.delete(fxKey(opId));
  });
  return true;
}

/**
 * Try again: queue a refused call anew under a NEW op id (the server remembers the old id's answer). Calls that were refused only
 * because they used this one's result (`dependency_failed`) are queued again after it, their `{{op:…}}` tokens pointing at the new id.
 * The saved optimistic patches are re-applied. Returns the new op ids (the first is the call itself).
 */
export async function retryApiCall(db: PosLocalDb, opId: string, now?: () => Date): Promise<string[]> {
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
      needs: opIdsIn(payload).filter((id) => pending.has(id)),
      apply: async () => {
        if (snap) await saveFx(db, idMap[old.opId], { snap });
      },
    };
    await enqueue(db, input, now);
    await db.transaction("rw", [db.outbox, db.meta], async () => {
      await db.outbox.delete(old.opId);
      await db.meta.delete(fxKey(old.opId));
    });
  }
  return group.map((o) => idMap[o.opId]);
}

/** The reason the sync centre shows for a refused call: a known code gets a friendly line (translation key), anything else the server's own text. */
export function apiCallReasonKey(code: string | null | undefined): string | null {
  if (code === "api_call_not_allowed") return "sync.apiCall.reason.not_allowed";
  if (code === "dependency_failed") return "sync.apiCall.reason.dependency_failed";
  return null;
}

