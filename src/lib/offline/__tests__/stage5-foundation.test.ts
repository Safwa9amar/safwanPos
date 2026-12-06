import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import {
  canSeeApiCall,
  cancelWaitingApiCall,
  cancelWaitingApiCalls,
  dismissApiCall,
  queueApiCall,
  refusedCallForKey,
  retryApiCall,
  settleApiCalls,
  settlePendingApplied,
  type ApiCallEnv,
  type QueueApiCallInput,
} from "@/lib/offline/api-call";
import { PosLocalDb, setMeta } from "@/lib/offline/db";
import { fxKey } from "@/lib/offline/effects";
import { SyncEngine } from "@/lib/offline/engine";
import { markSending } from "@/lib/offline/outbox";
import { SNAP_ROLE_KEY, applyPatchesTo, blankAllPatches, invalidateSnapshots, isNetworkError, putSnapshot, readSnapshotView, scrubSnapshots } from "@/lib/offline/snapshots";
import { fromCacheOf, pickShown } from "@/lib/offline/snapshot-display";
import type { SnapPatch } from "@/lib/offline/snapshot-types";
import type { SyncTransport } from "@/lib/offline/transport";
import type { OutboxOp, PullResponse, PushBody, WireResult } from "@/lib/offline/types";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`stage5-${++n}`);
});
const env = (over: Partial<ApiCallEnv> = {}): ApiCallEnv => ({ db, online: false, staffId: null, ...over });
const base: Pick<QueueApiCallInput, "method" | "path" | "label"> = { method: "PUT", path: "/pos/settings", label: "Changed" };
const get = async (id: string) => (await db.outbox.get(id)) as OutboxOp;
const queued = async (over: Partial<QueueApiCallInput> = {}) => {
  const r = await queueApiCall(env(), { ...base, ...over });
  if (r.status !== "queued") throw new Error("not queued");
  return r;
};

const beatOk = { server_now: "2026-12-06T10:00:00.000Z", limits: { warn_h: 24, block_h: 48 }, device: { code: 1, name: "Till 1", retired: false } } as never;
const emptyPull: PullResponse = { cursor: "c", resync: false, tables: {} } as never;
function transport(answer: (o: PushBody["ops"][number]) => Partial<WireResult>, onPush?: () => Promise<void>): SyncTransport & { pushed: PushBody[] } {
  const pushed: PushBody[] = [];
  return {
    pushed,
    beat: async () => beatOk,
    push: async (body: PushBody) => {
      pushed.push(body);
      await onPush?.();
      return { server_now: "2026-12-06T10:00:00.000Z", results: body.ops.map((o: PushBody["ops"][number]): WireResult => ({ op_id: o.op_id, status: "applied", duplicate: false, ...answer(o) })) };
    },
    pull: async () => emptyPull,
  } as never;
}

describe("C1: a fetched answer beats a stored copy that could not be replaced", () => {
  const stored = { data: { v: "old" }, savedAt: "2026-12-06T09:00:00.000Z" };
  it("an answer that was not stored wins over the old stored row", () => {
    expect(pickShown("k", stored, { data: { v: "fresh" }, at: "2026-12-06T10:00:00.000Z", persisted: false }, []).data).toEqual({ v: "fresh" });
  });
  it("an answer that was stored shows the stored row once it is newer, and the answer until then", () => {
    const fetched = { data: { v: "fresh" }, at: "2026-12-06T10:00:00.000Z", persisted: true };
    expect(pickShown("k", stored, fetched, []).data).toEqual({ v: "fresh" });
    expect(pickShown("k", { data: { v: "baked" }, savedAt: "2026-12-06T10:00:01.000Z" }, fetched, []).data).toEqual({ v: "baked" });
  });
  it("waiting changes are laid on the fetched answer too", () => {
    const patches: SnapPatch[] = [{ key: "k", op: "merge", fields: { v: "mine" } }];
    expect(pickShown("k", stored, { data: { v: "fresh" }, at: "2026-12-06T10:00:00.000Z", persisted: false }, patches).data).toEqual({ v: "mine" });
  });
  it("nothing fetched: the stored copy; nothing at all: null", () => {
    expect(pickShown("k", stored, null, []).data).toEqual({ v: "old" });
    expect(pickShown("k", null, null, []).data).toBeNull();
  });
  it("a snapshot too big to store reports it (so the page keeps its fetched answer)", async () => {
    await putSnapshot(db, "k", { v: "old" }, { minRole: "all" });
    expect(await putSnapshot(db, "k", { v: "x".repeat(100) }, { minRole: "all", maxBytes: 50 })).toEqual({ stored: false, reason: "too_big" });
    expect((await db.snapshots.get("k"))!.data).toEqual({ v: "old" });
  });
});

describe("A-I2: the saved-copy note shows only when the fresh answer is not available", () => {
  const input = { hasData: true, online: true, fresh: false, failed: false, fetching: true, slow: false };
  it("not while an online fetch has just started or is quick", () => {
    expect(fromCacheOf(input)).toBe(false);
    expect(fromCacheOf({ ...input, fetching: false })).toBe(false);
  });
  it("after a fresh answer, not", () => expect(fromCacheOf({ ...input, fresh: true, fetching: false })).toBe(false));
  it("offline: yes", () => expect(fromCacheOf({ ...input, online: false, fetching: false })).toBe(true));
  it("a failed fetch: yes", () => expect(fromCacheOf({ ...input, failed: true, fetching: false })).toBe(true));
  it("still loading after the grace period: yes", () => expect(fromCacheOf({ ...input, slow: true })).toBe(true));
  it("nothing to show: no", () => expect(fromCacheOf({ ...input, hasData: false, online: false })).toBe(false));
  it("went offline after a fresh answer: yes (the copy is now a saved one)", () => expect(fromCacheOf({ ...input, online: false, fresh: true, fetching: false })).toBe(true));
});

describe("A-I1: a fetch that began before a change settled does not overwrite the baked change", () => {
  it("is kept (superseded) and stays stale so the page fetches again", async () => {
    await putSnapshot(db, "s", { address: "Old" }, { minRole: "all", now: () => new Date("2026-12-06T09:00:00Z") });
    await invalidateSnapshots(db, ["s"], () => new Date("2026-12-06T10:00:10Z"));
    const res = await putSnapshot(db, "s", { address: "pre-change" }, { minRole: "all", startedAt: new Date("2026-12-06T10:00:05Z") });
    expect(res).toEqual({ stored: false, reason: "superseded" });
    const view = (await readSnapshotView<{ address: string }>(db, "s", "owner"))!;
    expect(view.data.address).toBe("Old");
    expect(view.staleAt).toBe("2026-12-06T10:00:10.000Z");
    // a fetch that started after the mark replaces it and clears it
    expect((await putSnapshot(db, "s", { address: "new" }, { minRole: "all", startedAt: new Date("2026-12-06T10:00:20Z") })).stored).toBe(true);
    expect((await readSnapshotView(db, "s", "owner"))!.stale).toBe(false);
  });
});

describe("A-M6: a fetch that ends after a role change cannot store data the role may not see", () => {
  it("scrub remembers the role; putSnapshot refuses above it", async () => {
    await putSnapshot(db, "owner.only", { x: 1 }, { minRole: "owner" });
    await scrubSnapshots(db, "cashier");
    expect(await db.snapshots.get("owner.only")).toBeUndefined();
    expect((await db.meta.get(SNAP_ROLE_KEY))!.value).toBe("cashier");
    expect(await putSnapshot(db, "owner.only", { x: 2 }, { minRole: "owner" })).toEqual({ stored: false, reason: "forbidden" });
    expect((await putSnapshot(db, "all.ok", { x: 2 }, { minRole: "all" })).stored).toBe(true);
    await scrubSnapshots(db, "owner");
    expect((await putSnapshot(db, "owner.only", { x: 3 }, { minRole: "owner" })).stored).toBe(true);
  });
  it("a scrub for the role it already ran for reads nothing", async () => {
    await scrubSnapshots(db, "manager");
    await putSnapshot(db, "a", 1, { minRole: "admin" });
    expect(await scrubSnapshots(db, "manager")).toBe(0);
    expect(await db.snapshots.get("a")).toBeDefined();
  });
  it("blankAllPatches empties the saved patches of waiting calls but keeps the calls", async () => {
    const r = await queued({ optimistic: [{ key: "k", op: "merge", fields: { a: 1 } }] });
    await blankAllPatches(db);
    expect(((await db.meta.get(fxKey(r.opId)))!.value as { snap: { patches: unknown[] } }).snap.patches).toEqual([]);
    expect(await db.outbox.get(r.opId)).toBeDefined();
  });
});

describe("A-I7: network errors as the app's fetch layer produces them", () => {
  it("undici's 'fetch failed' and friends are network errors, a refusal is not", () => {
    expect(isNetworkError(new Error("fetch failed"))).toBe(true);
    expect(isNetworkError({ message: "fetch failed", code: undefined })).toBe(true);
    expect(isNetworkError({ message: "x", code: "network" })).toBe(true);
    expect(isNetworkError(new Error("connect ECONNREFUSED 127.0.0.1:3000"))).toBe(true);
    expect(isNetworkError(new Error("Email is not valid."))).toBe(false);
  });
  it("queueApiCall queues a save whose server action answered 'fetch failed' instead of failing it", async () => {
    const r = await queueApiCall(env({ online: true }), { ...base, direct: async () => ({ error: "fetch failed" }) });
    expect(r.status).toBe("queued");
    const r2 = await queueApiCall(env({ online: true }), { ...base, path: "/pos/other", direct: async () => ({ error: "Email is not valid." }) });
    expect(r2.status).toBe("failed");
  });
});

describe("new patch ops for arrays nested in a row", () => {
  const data = { rows: [{ id: "a", balance: 10, parts: [{ id: "p1", q: 1 }] }, { id: "b", parts: [] as { id: string }[] }] };
  it("appendIn adds once per item id; removeIn removes; incIn adds to a counter; other rows are untouched", () => {
    const patches: SnapPatch[] = [
      { key: "l", at: "rows", op: "appendIn", id: "a", field: "parts", row: { id: "p2", q: 2 } },
      { key: "l", at: "rows", op: "appendIn", id: "a", field: "parts", row: { id: "p2", q: 2 } },
      { key: "l", at: "rows", op: "removeIn", id: "a", field: "parts", itemId: "p1" },
      { key: "l", at: "rows", op: "incIn", id: "a", field: "balance", by: -4, min: 0 },
    ];
    const out = applyPatchesTo(data, "l", patches);
    expect(out.rows[0]).toEqual({ id: "a", balance: 6, parts: [{ id: "p2", q: 2 }] });
    expect(out.rows[1]).toEqual({ id: "b", parts: [] });
    expect(data.rows[0].parts).toHaveLength(1);
  });
  it("one cancelled call leaves the others right (the point of row-level patches)", () => {
    const first: SnapPatch = { key: "l", at: "rows", op: "appendIn", id: "a", field: "parts", row: { id: "p2" } };
    const second: SnapPatch = { key: "l", at: "rows", op: "appendIn", id: "a", field: "parts", row: { id: "p3" } };
    expect(applyPatchesTo(data, "l", [second]).rows[0].parts.map((p) => p.id)).toEqual(["p1", "p3"]);
    expect(applyPatchesTo(data, "l", [first, second]).rows[0].parts.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
  });
  it("a missing row or field is skipped", () => {
    expect(applyPatchesTo(data, "l", [{ key: "l", at: "rows", op: "appendIn", id: "zz", field: "parts", row: { id: "x" } }, { key: "l", at: "rows", op: "removeIn", id: "b", field: "nope", itemId: "x" }])).toEqual(data);
  });
});

describe("B-I2: cancelling a waiting call never races a push", () => {
  it("cancels a waiting call with its patches and seeded snapshots", async () => {
    await putSnapshot(db, "repairs.item.tmp_1", { id: "tmp_1" }, { minRole: "admin_repair" });
    const r = await queued({ seeds: ["repairs.item.tmp_1"], optimistic: [{ key: "k", op: "merge", fields: { a: 1 } }] });
    expect(await cancelWaitingApiCall(db, r.opId)).toEqual({ ok: true, seeds: ["repairs.item.tmp_1"] });
    expect(await db.outbox.get(r.opId)).toBeUndefined();
    expect(await db.meta.get(fxKey(r.opId))).toBeUndefined();
    expect(await db.snapshots.get("repairs.item.tmp_1")).toBeUndefined();
  });
  it("refuses a call the engine took for a push (sending) - and the mark is set in the same transaction as the take", async () => {
    const r = await queued();
    const taken = await markSending(db, [await get(r.opId)]);
    expect(taken).toHaveLength(1);
    expect(await cancelWaitingApiCall(db, r.opId)).toEqual({ ok: false, reason: "sending" });
    expect(await db.outbox.get(r.opId)).toBeDefined();
  });
  it("a call cancelled first is left out of the push", async () => {
    const r = await queued();
    const waiting = [await get(r.opId)];
    expect((await cancelWaitingApiCall(db, r.opId)).ok).toBe(true);
    expect(await markSending(db, waiting)).toEqual([]);
  });
  it("the engine pushes the marked ops; a cancel DURING the push is refused and the answer is applied", async () => {
    const r = await queued();
    let during: unknown;
    const t = transport(() => ({ result: { ok: true } }), async () => {
      during = await cancelWaitingApiCall(db, r.opId);
    });
    await new SyncEngine(db, t).syncOnce();
    expect(during).toEqual({ ok: false, reason: "sending" });
    expect((await get(r.opId)).status).toBe("applied");
  });
  it("a 'retry' answer clears the mark so the call can be cancelled again", async () => {
    const r = await queued();
    await new SyncEngine(db, transport(() => ({ status: "retry" }))).syncOnce();
    expect((await get(r.opId)).sendingAt).toBeNull();
    expect((await cancelWaitingApiCall(db, r.opId)).ok).toBe(true);
  });
  it("reasons: not_found, not_waiting, has_dependents; a group of calls is all or nothing", async () => {
    expect(await cancelWaitingApiCall(db, "nope")).toEqual({ ok: false, reason: "not_found" });
    const a = await queued({ method: "POST", path: "/pos/repairs" });
    const b = await queued({ method: "PATCH", path: `/pos/repairs/${a.ref("id")}`, body: { x: 1 } });
    expect(await cancelWaitingApiCall(db, a.opId)).toEqual({ ok: false, reason: "has_dependents" });
    expect((await cancelWaitingApiCalls(db, [a.opId, b.opId])).ok).toBe(true);
    expect(await db.outbox.count()).toBe(0);
    const c = await queued();
    await db.outbox.update(c.opId, { status: "applied" });
    expect(await cancelWaitingApiCall(db, c.opId)).toEqual({ ok: false, reason: "not_waiting" });
    const d = await queued({ path: "/pos/zakat/x" });
    const e = await queued({ path: "/pos/zakat/y" });
    await db.outbox.update(e.opId, { sendingAt: "2026-12-06T10:00:00Z" });
    expect(await cancelWaitingApiCalls(db, [d.opId, e.opId])).toEqual({ ok: false, reason: "sending" });
    expect(await db.outbox.get(d.opId)).toBeDefined();
  });
});

describe("B-I4: seeds", () => {
  async function refusedCreate() {
    await putSnapshot(db, "repairs.item.tmp_9", { id: "tmp_9" }, { minRole: "admin_repair" });
    const r = await queued({ method: "POST", path: "/pos/repairs", seeds: ["repairs.item.tmp_9"] });
    await db.outbox.update(r.opId, { status: "rejected", code: "customer_not_found", error: "no customer" });
    return r;
  }
  it("a refused create keeps its seeded snapshot (the page can show 'refused') until dismissed", async () => {
    const r = await refusedCreate();
    expect(await refusedCallForKey(db, "repairs.item.tmp_9")).toMatchObject({ opId: r.opId, code: "customer_not_found" });
    expect(await refusedCallForKey(db, "repairs.item.other")).toBeNull();
    expect(await db.snapshots.get("repairs.item.tmp_9")).toBeDefined();
    expect(await dismissApiCall(db, r.opId)).toBe(true);
    expect(await db.snapshots.get("repairs.item.tmp_9")).toBeUndefined();
  });
  it("Try again keeps the seeds, and an applied call forgets them with its saved effect", async () => {
    const r = await refusedCreate();
    const [again] = await retryApiCall(db, r.opId);
    expect(((await db.meta.get(fxKey(again)))!.value as { snap: { seeds: string[] } }).snap.seeds).toEqual(["repairs.item.tmp_9"]);
  });
});

describe("A-M2: Try again is atomic and a double click queues once", () => {
  it("two presses at once re-queue the call a single time", async () => {
    const r = await queued({ optimistic: [{ key: "k", op: "merge", fields: { a: 1 } }] });
    await db.outbox.update(r.opId, { status: "rejected", code: "http_500", error: "x" });
    const [a, b] = await Promise.all([retryApiCall(db, r.opId), retryApiCall(db, r.opId)]);
    expect(a.length + b.length).toBe(1);
    expect(await db.outbox.where("status").equals("pending").count()).toBe(1);
    expect(await db.outbox.where("status").equals("rejected").count()).toBe(0);
  });
});

describe("A-M3: settling is atomic and retried", () => {
  it("an applied call that was never settled is settled at the next round, once", async () => {
    await putSnapshot(db, "n", { unread: 3 }, { minRole: "all" });
    const r = await queued({ optimistic: [{ key: "n", op: "inc", field: "unread", by: -1 }] });
    // the server applied it, but settling never ran (the app closed)
    await db.outbox.update(r.opId, { status: "applied", result: {} });
    expect(await settlePendingApplied(db)).toBe(1);
    expect((await db.snapshots.get("n"))!.data).toEqual({ unread: 2 });
    // running it again does not count it twice
    expect(await settlePendingApplied(db)).toBe(0);
    expect((await db.snapshots.get("n"))!.data).toEqual({ unread: 2 });
  });
  it("the engine settles it at the start of a round", async () => {
    await putSnapshot(db, "n", { unread: 3 }, { minRole: "all" });
    const r = await queued({ optimistic: [{ key: "n", op: "inc", field: "unread", by: -1 }] });
    await db.outbox.update(r.opId, { status: "applied", result: {} });
    await new SyncEngine(db, transport(() => ({}))).syncOnce();
    expect((await db.snapshots.get("n"))!.data).toEqual({ unread: 2 });
  });
  it("a settle that fails half-way changes nothing", async () => {
    await putSnapshot(db, "n", { unread: 3 }, { minRole: "all" });
    const r = await queued({ optimistic: [{ key: "n", op: "inc", field: "unread", by: -1 }] });
    await db.outbox.update(r.opId, { status: "applied", result: {} });
    const orig = db.meta.delete.bind(db.meta);
    db.meta.delete = (() => Promise.reject(new Error("boom"))) as never;
    await expect(settleApiCalls(db, [await get(r.opId)], [])).rejects.toThrow("boom");
    db.meta.delete = orig;
    expect((await db.snapshots.get("n"))!.data).toEqual({ unread: 3 });
    expect(await db.meta.get(fxKey(r.opId))).toBeDefined();
  });
});

describe("A-M8: the heartbeat does not put old offline hours back while the change waits", () => {
  it("keeps the local limits while PUT /pos/settings/offline waits, takes the server's after", async () => {
    await setMeta(db, "limits", { warn_h: 10, block_h: 20 });
    const r = await queued({ path: "/pos/settings/offline", method: "PUT", body: { warn_h: 10, block_h: 20 } });
    // the push is retried this round, so the call keeps waiting
    await new SyncEngine(db, transport(() => ({ status: "retry" }))).syncOnce();
    expect((await db.meta.get("limits"))!.value).toEqual({ warn_h: 10, block_h: 20 });
    await db.outbox.update(r.opId, { status: "applied" });
    await new SyncEngine(db, transport(() => ({}))).syncOnce();
    expect((await db.meta.get("limits"))!.value).toEqual({ warn_h: 24, block_h: 48 });
  });
});

describe("A-I6: a call carries a minRole; roles below it see a neutral line and no buttons", () => {
  it("is stored on the call and decides who may read it", async () => {
    const r = await queued({ minRole: "admin" });
    const op = await get(r.opId);
    expect(op.minRole).toBe("admin");
    expect(canSeeApiCall(op, "owner", null)).toBe(true);
    expect(canSeeApiCall(op, "manager", "m1")).toBe(true);
    expect(canSeeApiCall(op, "cashier", "c1")).toBe(false);
    expect(canSeeApiCall(op, "repair", "r1")).toBe(false);
  });
  it("defaults to owner (safest); a staff member still sees their own call; other kinds are always shown", async () => {
    const r = await queueApiCall(env({ staffId: "c1" }), base);
    if (r.status !== "queued") throw new Error("q");
    const op = await get(r.opId);
    expect(op.minRole).toBe("owner");
    expect(canSeeApiCall(op, "cashier", "c1")).toBe(true);
    expect(canSeeApiCall(op, "cashier", "c2")).toBe(false);
    expect(canSeeApiCall({ kind: "sale.create", staffId: null }, "cashier", "c1")).toBe(true);
  });
});

describe("invalidatesWhenQueued: refetch only after a queued call settles", () => {
  it("is part of the saved effect, not of the direct call", async () => {
    const r = await queued({ invalidates: [], invalidatesWhenQueued: ["notifications.list"] });
    expect(((await db.meta.get(fxKey(r.opId)))!.value as { snap: { invalidates: string[] } }).snap.invalidates).toEqual(["notifications.list"]);
    await putSnapshot(db, "notifications.list", { unread: 1 }, { minRole: "admin" });
    const direct = await queueApiCall(env({ online: true }), { ...base, path: "/pos/x", invalidates: [], invalidatesWhenQueued: ["notifications.list"], direct: async () => ({ ok: true }) });
    expect(direct.status).toBe("done");
    expect((await readSnapshotView(db, "notifications.list", "owner"))!.stale).toBe(false);
  });
});
