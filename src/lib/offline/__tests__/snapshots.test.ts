import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { canSee } from "@/lib/offline/roles";
import {
  PREFETCH_TTL_MS,
  SNAPSHOT_MAX_BYTES,
  SnapshotFetchError,
  applyPatchesTo,
  bakePatches,
  clearSnapshots,
  ensureOk,
  invalidateSnapshots,
  isNetworkError,
  keyMatches,
  prefetchItems,
  putSnapshot,
  readSnapshotView,
  replaceIds,
  scrubSnapshots,
  snapKey,
  wipeAllSnapshots,
} from "@/lib/offline/snapshots";
import { saveFx } from "@/lib/offline/effects";
import { enqueue } from "@/lib/offline/outbox";
import type { SnapPatch } from "@/lib/offline/snapshot-types";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`snap-${++n}`);
});

const at = (iso: string) => () => new Date(iso);

describe("schema", () => {
  it("has the snapshots table, at the current schema version", () => {
    expect(db.verno).toBe(10);
    expect(db.snapshots.schema.primKey.name).toBe("key");
  });
});

describe("snapKey", () => {
  it("builds <area>.<thing>[.<id>] keys", () => {
    expect(snapKey("repairs.list")).toBe("repairs.list");
    expect(snapKey("repairs.item", "abc")).toBe("repairs.item.abc");
    expect(snapKey("repairs.item", 7)).toBe("repairs.item.7");
  });
  it("sorts params, leaves empty ones out and encodes values", () => {
    expect(snapKey("repairs.list", { status: "open", q: "a b", page: undefined, none: "", off: false })).toBe("repairs.list.q=a%20b&status=open");
    expect(snapKey("repairs.list", {})).toBe("repairs.list");
  });
  it("matches exact keys and trailing-* prefixes", () => {
    expect(keyMatches("a.b", "a.b")).toBe(true);
    expect(keyMatches("a.b", "a.bc")).toBe(false);
    expect(keyMatches("a.*", "a.b.c")).toBe(true);
    expect(keyMatches("a.*", "b.c")).toBe(false);
  });
});

describe("store and serve", () => {
  it("stores the server's answer and serves it to a role that may see it", async () => {
    const r = await putSnapshot(db, "settings.invoice", { name: "Shop" }, { minRole: "admin_repair", now: at("2026-12-06T10:00:00Z") });
    expect(r).toEqual({ stored: true, evicted: 0 });
    const row = await db.snapshots.get("settings.invoice");
    expect(row).toMatchObject({ savedAt: "2026-12-06T10:00:00.000Z", minRole: "admin_repair", data: { name: "Shop" } });
    expect(row!.bytes).toBe(JSON.stringify({ name: "Shop" }).length);
    expect(await readSnapshotView(db, "settings.invoice", "manager")).toMatchObject({ data: { name: "Shop" }, savedAt: "2026-12-06T10:00:00.000Z", stale: false, hasPending: false });
    expect(await readSnapshotView(db, "settings.invoice", "repair")).not.toBeNull();
  });
  it("replaces the previous answer of the same key", async () => {
    await putSnapshot(db, "k", { v: 1 }, { minRole: "all" });
    await putSnapshot(db, "k", { v: 2 }, { minRole: "all" });
    expect(await db.snapshots.count()).toBe(1);
    expect((await readSnapshotView<{ v: number }>(db, "k", "cashier"))!.data.v).toBe(2);
  });
  it("never serves a snapshot above the acting role, and nothing for an unknown role", async () => {
    await putSnapshot(db, "reports.profit", { profit: 100 }, { minRole: "owner" });
    await putSnapshot(db, "stock.low", [1], { minRole: "admin" });
    await putSnapshot(db, "pos.list", [1], { minRole: "all" });
    const seen = async (role: string | null) => (await Promise.all(["reports.profit", "stock.low", "pos.list"].map((k) => readSnapshotView(db, k, role)))).map((v) => v !== null);
    expect(await seen("owner")).toEqual([true, true, true]);
    expect(await seen("manager")).toEqual([false, true, true]);
    expect(await seen("cashier")).toEqual([false, false, true]);
    expect(await seen("repair")).toEqual([false, false, true]);
    expect(await seen(null)).toEqual([false, false, false]);
  });
  it("accepts an explicit role list as access", async () => {
    await putSnapshot(db, "flexy.x", 1, { minRole: ["owner", "manager", "cashier"] });
    expect(await readSnapshotView(db, "flexy.x", "cashier")).not.toBeNull();
    expect(await readSnapshotView(db, "flexy.x", "repair")).toBeNull();
    expect(canSee("owner", ["manager"])).toBe(true);
  });
});

describe("size guard and eviction", () => {
  it("skips a single snapshot above the limit (2 MB) and keeps the old one", async () => {
    expect(SNAPSHOT_MAX_BYTES).toBe(2 * 1024 * 1024);
    await putSnapshot(db, "big", { v: "old" }, { minRole: "all" });
    const r = await putSnapshot(db, "big", { v: "x".repeat(300) }, { minRole: "all", maxBytes: 200 });
    expect(r).toEqual({ stored: false, reason: "too_big" });
    expect((await db.snapshots.get("big"))!.data).toEqual({ v: "old" });
  });
  it("refuses what cannot be serialised", async () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    expect(await putSnapshot(db, "x", loop, { minRole: "all" })).toEqual({ stored: false, reason: "unserializable" });
    expect(await putSnapshot(db, "y", undefined, { minRole: "all" })).toEqual({ stored: false, reason: "unserializable" });
  });
  it("removes the oldest snapshots first when the total cap would be passed, never the one being written", async () => {
    const blob = (c: string, n = 100) => ({ v: c.repeat(n) }); // ~108 bytes for 100
    await putSnapshot(db, "a", blob("a"), { minRole: "all", now: at("2026-12-06T10:00:00Z"), totalMaxBytes: 330 });
    await putSnapshot(db, "b", blob("b"), { minRole: "all", now: at("2026-12-06T10:01:00Z"), totalMaxBytes: 330 });
    await putSnapshot(db, "c", blob("c"), { minRole: "all", now: at("2026-12-06T10:02:00Z"), totalMaxBytes: 330 });
    expect(await db.snapshots.count()).toBe(3);
    // 3 x 108 + 208 > 330: the two oldest go, the newest stay
    const r = await putSnapshot(db, "d", blob("d", 200), { minRole: "all", now: at("2026-12-06T10:03:00Z"), totalMaxBytes: 330 });
    expect(r).toEqual({ stored: true, evicted: 2 });
    expect((await db.snapshots.toArray()).map((s) => s.key).sort()).toEqual(["c", "d"]);
  });
  it("rewriting a key does not count its old size twice", async () => {
    const blob = { v: "z".repeat(100) };
    await putSnapshot(db, "a", blob, { minRole: "all", totalMaxBytes: 200 });
    expect(await putSnapshot(db, "a", blob, { minRole: "all", totalMaxBytes: 200 })).toEqual({ stored: true, evicted: 0 });
  });
});

describe("role scrub", () => {
  it("deletes the snapshots above the new acting role and keeps the rest", async () => {
    await putSnapshot(db, "reports.profit", 1, { minRole: "owner" });
    await putSnapshot(db, "stock.low", 1, { minRole: "admin" });
    await putSnapshot(db, "repairs.list", 1, { minRole: "admin_repair" });
    await putSnapshot(db, "pos.list", 1, { minRole: "all" });
    expect(await scrubSnapshots(db, "cashier")).toBe(3);
    expect((await db.snapshots.toArray()).map((s) => s.key)).toEqual(["pos.list"]);
  });
  it("a manager keeps admin data but loses owner-only data; the owner loses nothing", async () => {
    await putSnapshot(db, "o", 1, { minRole: "owner" });
    await putSnapshot(db, "a", 1, { minRole: "admin" });
    expect(await scrubSnapshots(db, "owner")).toBe(0);
    expect(await scrubSnapshots(db, "manager")).toBe(1);
    expect((await db.snapshots.toArray()).map((s) => s.key)).toEqual(["a"]);
  });
  it("a repair member keeps the admin_repair snapshots", async () => {
    await putSnapshot(db, "r", 1, { minRole: "admin_repair" });
    expect(await scrubSnapshots(db, "repair")).toBe(0);
  });
  it("also empties the patches a refused call kept for Try again when the role may not see their data", async () => {
    const op = await enqueue(db, { kind: "api.call", payload: { method: "PUT", path: "/pos/x" }, apply: async () => { await saveFx(db, "r1", { snap: { patches: [{ key: "k", op: "merge", fields: { cost: 5 } }], invalidates: [], minRole: "owner" } }); }, opId: "r1" });
    await db.outbox.update(op.opId, { status: "rejected" });
    await scrubSnapshots(db, "cashier");
    expect(((await db.meta.get("fx:r1"))!.value as { snap: { patches: unknown[] } }).snap.patches).toEqual([]);
  });
});

describe("sign-out", () => {
  it("clearSnapshots empties this store's snapshots", async () => {
    await putSnapshot(db, "a", 1, { minRole: "all" });
    await clearSnapshots(db);
    expect(await db.snapshots.count()).toBe(0);
  });
  it("wipeAllSnapshots empties every store's database on this browser and leaves the other tables", async () => {
    const other = new PosLocalDb(`snap-other-${n}`);
    await putSnapshot(db, "a", 1, { minRole: "all" });
    await putSnapshot(other, "b", 1, { minRole: "all" });
    await other.customers.put({ id: "c", name: "Ali", phone: null, balance: 0, credit_limit: null, updated_at: "u" });
    db.close();
    other.close();
    await wipeAllSnapshots();
    const again = new PosLocalDb(`snap-${n}`);
    const again2 = new PosLocalDb(`snap-other-${n}`);
    expect(await again.snapshots.count()).toBe(0);
    expect(await again2.snapshots.count()).toBe(0);
    expect(await again2.customers.count()).toBe(1);
    again.close();
    again2.close();
  });
});

describe("patches", () => {
  const data = { unread: 3, notifications: [{ id: "a", is_unread: true }, { id: "b", is_unread: false }] };
  type NoKey<T> = T extends unknown ? Omit<T, "key"> : never;
  const p = (x: NoKey<SnapPatch>): SnapPatch => ({ key: "k", ...x }) as SnapPatch;

  it("does not change its input", () => {
    const copy = structuredClone(data);
    applyPatchesTo(data, "k", [p({ at: "notifications", op: "update", id: "a", fields: { is_unread: false } })]);
    expect(data).toEqual(copy);
  });
  it("appends, prepends (once per id), updates, removes", () => {
    const out = applyPatchesTo(data, "k", [
      p({ at: "notifications", op: "append", row: { id: "c", is_unread: true } }),
      p({ at: "notifications", op: "append", row: { id: "c", is_unread: true } }),
      p({ at: "notifications", op: "prepend", row: { id: "z" } }),
      p({ at: "notifications", op: "update", id: "a", fields: { is_unread: false } }),
      p({ at: "notifications", op: "remove", id: "b" }),
    ]);
    expect(out.notifications).toEqual([{ id: "z" }, { id: "a", is_unread: false }, { id: "c", is_unread: true }]);
  });
  it("merges into an object, counts with a floor, and updates all matching rows", () => {
    const out = applyPatchesTo(data, "k", [
      p({ op: "merge", fields: { extra: 1 } }),
      p({ op: "inc", field: "unread", by: -5, min: 0 }),
      p({ at: "notifications", op: "updateAll", where: { is_unread: false }, fields: { seen: true } }),
    ]);
    expect(out).toMatchObject({ extra: 1, unread: 0 });
    expect(out.notifications).toEqual([{ id: "a", is_unread: true }, { id: "b", is_unread: false, seen: true }]);
  });
  it("sets the root or a nested value, uses a custom id field", () => {
    expect(applyPatchesTo({ a: 1 }, "k", [p({ op: "set", value: { a: 2 } })])).toEqual({ a: 2 });
    expect(applyPatchesTo({ x: { y: 1 } }, "k", [p({ at: "x.y", op: "set", value: 9 })])).toEqual({ x: { y: 9 } });
    expect(applyPatchesTo({ rows: [{ rid: 1, v: 0 }] }, "k", [p({ at: "rows", op: "update", id: 1 as unknown as string, idField: "rid", fields: { v: 1 } })])).toEqual({ rows: [{ rid: 1, v: 1 }] });
  });
  it("skips a patch whose target is missing and patches of other keys", () => {
    expect(applyPatchesTo(data, "k", [p({ at: "nope", op: "append", row: { id: "q" } })])).toEqual(data);
    expect(applyPatchesTo(data, "other", [p({ op: "merge", fields: { x: 1 } })])).toBe(data);
  });
  it("a wildcard patch hits every variant of a key", () => {
    const out = applyPatchesTo({ rows: [] as unknown[] }, "repairs.list.status=open", [{ key: "repairs.list*", at: "rows", op: "append", row: { id: "n" } }]);
    expect(out.rows).toEqual([{ id: "n" }]);
  });
  it("replaceIds swaps a temp id inside strings, keys and nested values", () => {
    expect(replaceIds({ id: "tmp_1", path: "/x/tmp_1/y", tmp_1: [{ ref: "tmp_1" }], n: 3 }, { tmp_1: "real" })).toEqual({ id: "real", path: "/x/real/y", real: [{ ref: "real" }], n: 3 });
  });
});

describe("waiting changes on top of the stored value", () => {
  it("are applied when read and stop when the call is no longer waiting", async () => {
    await putSnapshot(db, "list", { rows: [{ id: "a" }] }, { minRole: "all" });
    await enqueue(db, {
      kind: "api.call",
      payload: { method: "POST", path: "/pos/x" },
      opId: "op1",
      apply: async () => {
        await saveFx(db, "op1", { snap: { patches: [{ key: "list", at: "rows", op: "append", row: { id: "tmp_1" } }], invalidates: [] } });
      },
    });
    expect((await readSnapshotView<{ rows: unknown[] }>(db, "list", "owner"))!.data.rows).toHaveLength(2);
    expect((await readSnapshotView(db, "list", "owner"))!.hasPending).toBe(true);
    // a fresh server answer replaces the base; the waiting change is still on top
    await putSnapshot(db, "list", { rows: [{ id: "a" }, { id: "b" }] }, { minRole: "all" });
    expect((await readSnapshotView<{ rows: unknown[] }>(db, "list", "owner"))!.data.rows).toHaveLength(3);
    await db.outbox.update("op1", { status: "rejected" });
    expect((await readSnapshotView<{ rows: unknown[] }>(db, "list", "owner"))!.data.rows).toHaveLength(2);
  });
});

describe("invalidate and bake", () => {
  it("marks matching snapshots stale; a fetch that started before the mark does not clear it", async () => {
    await putSnapshot(db, "repairs.list", 1, { minRole: "all" });
    await putSnapshot(db, "repairs.item.1", 1, { minRole: "all" });
    await putSnapshot(db, "other", 1, { minRole: "all" });
    expect(await invalidateSnapshots(db, ["repairs."], at("2026-12-06T10:00:10Z"))).toBe(2);
    expect((await readSnapshotView(db, "repairs.list", "owner"))!.stale).toBe(true);
    expect((await readSnapshotView(db, "other", "owner"))!.stale).toBe(false);
    await putSnapshot(db, "repairs.list", 2, { minRole: "all", startedAt: new Date("2026-12-06T10:00:05Z") });
    expect((await readSnapshotView(db, "repairs.list", "owner"))!.stale).toBe(true);
    await putSnapshot(db, "repairs.list", 3, { minRole: "all", startedAt: new Date("2026-12-06T10:00:20Z") });
    expect((await readSnapshotView(db, "repairs.list", "owner"))!.stale).toBe(false);
  });
  it("bakePatches writes a patch into the stored rows it targets", async () => {
    await putSnapshot(db, "a", { n: 1 }, { minRole: "all" });
    await putSnapshot(db, "b", { n: 1 }, { minRole: "all" });
    await bakePatches(db, [{ key: "a", op: "merge", fields: { n: 2 } }]);
    expect((await db.snapshots.get("a"))!.data).toEqual({ n: 2 });
    expect((await db.snapshots.get("b"))!.data).toEqual({ n: 1 });
  });
});

describe("prefetch for item pages", () => {
  it("stores the details a list already carries, with no request", async () => {
    const load = vi.fn();
    const stored = await prefetchItems(db, [{ key: "i.1", data: { id: 1 } }, { key: "i.2", data: { id: 2 } }], { minRole: "admin" });
    expect(stored).toBe(2);
    expect(load).not.toHaveBeenCalled();
    expect((await db.snapshots.get("i.2"))!.minRole).toBe("admin");
  });
  it("fetches the rest at most `concurrency` at a time, capped, skipping fresh ones, surviving failures", async () => {
    await putSnapshot(db, "i.fresh", { id: "fresh" }, { minRole: "all", now: at("2026-12-06T10:00:00Z") });
    let active = 0;
    let peak = 0;
    const calls: string[] = [];
    const load = (id: string) => async () => {
      calls.push(id);
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      if (id === "bad") throw new Error("offline");
      return { id };
    };
    const ids = ["fresh", "bad", ...Array.from({ length: 10 }, (_, i) => `n${i}`)];
    const stored = await prefetchItems(db, ids.map((id) => ({ key: `i.${id}`, load: load(id) })), { minRole: "all", concurrency: 2, cap: 6, now: at("2026-12-06T10:05:00Z") });
    // cap 6 = fresh, bad, n0..n3 ; fresh is skipped (younger than the TTL), bad fails
    expect(peak).toBe(2);
    expect(calls.sort()).toEqual(["bad", "n0", "n1", "n2", "n3"]);
    expect(stored).toBe(4);
    expect(PREFETCH_TTL_MS).toBeGreaterThan(5 * 60 * 1000);
  });
  it("refetches an item older than the TTL or marked stale", async () => {
    await putSnapshot(db, "i.old", { v: 1 }, { minRole: "all", now: at("2026-12-06T10:00:00Z") });
    const load = vi.fn(async () => ({ v: 2 }));
    await prefetchItems(db, [{ key: "i.old", load }], { minRole: "all", now: at("2026-12-06T11:00:00Z") });
    expect(load).toHaveBeenCalledTimes(1);
    expect((await db.snapshots.get("i.old"))!.data).toEqual({ v: 2 });
  });
});

describe("offline fallback helpers", () => {
  it("tells network failures from server answers", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true);
    expect(isNetworkError(Object.assign(new Error("x"), { name: "AbortError" }))).toBe(true);
    expect(isNetworkError(new SnapshotFetchError("Blink unreachable", "network"))).toBe(true);
    expect(isNetworkError(new SnapshotFetchError("Not allowed", "forbidden"))).toBe(false);
    expect(isNetworkError(new Error("Notification not found"))).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });
  it("ensureOk throws the action's { error } and passes a success through", () => {
    expect(ensureOk({ profile: { a: 1 } } as { profile: { a: number } } | { error: string })).toEqual({ profile: { a: 1 } });
    expect(() => ensureOk({ error: "nope", code: "forbidden" } as { error: string; code: string })).toThrow(SnapshotFetchError);
    try {
      ensureOk({ error: "x", code: "network" } as { error: string; code: string });
    } catch (e) {
      expect((e as SnapshotFetchError).network).toBe(true);
    }
  });
});
