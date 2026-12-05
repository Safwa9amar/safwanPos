import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, getMeta, setMeta } from "@/lib/offline/db";
import { OfflineBlockedError } from "@/lib/offline/offline-blocked";
import { applyResults, enqueue, oldestPendingAt, pendingCount, pendingOps } from "@/lib/offline/outbox";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`outbox-${++n}`);
});
const at = (iso: string) => () => new Date(iso);

describe("outbox", () => {
  it("numbers operations in the order they were made", async () => {
    const a = await enqueue(db, { kind: "sync.ping", payload: 1 });
    const b = await enqueue(db, { kind: "sync.ping", payload: 2 });
    expect([a.seq, b.seq]).toEqual([1, 2]);
    expect(a.opId).not.toBe(b.opId);
    expect((await pendingOps(db)).map((o) => o.payload)).toEqual([1, 2]);
    expect(await pendingCount(db)).toBe(2);
  });

  it("saves the operation and its effect on the local copy together", async () => {
    await enqueue(db, {
      kind: "sync.ping",
      payload: null,
      apply: async () => {
        await db.staff.put({ id: "s1", name: "Amine", role: "cashier", is_active: true, pin_verifier: null, updated_at: "x" });
      },
    });
    expect(await db.staff.count()).toBe(1);

    await expect(
      enqueue(db, {
        kind: "sync.ping",
        payload: null,
        apply: async () => {
          await db.staff.put({ id: "s2", name: "Bad", role: "cashier", is_active: true, pin_verifier: null, updated_at: "x" });
          throw new Error("local rule failed");
        },
      })
    ).rejects.toThrow("local rule failed");
    expect(await db.staff.count()).toBe(1);
    expect(await pendingCount(db)).toBe(1);
  });

  it("gives the oldest waiting time", async () => {
    expect(await oldestPendingAt(db)).toBeNull();
    await enqueue(db, { kind: "sync.ping", payload: 1 }, at("2026-12-06T08:00:00.000Z"));
    await enqueue(db, { kind: "sync.ping", payload: 2 }, at("2026-12-06T09:00:00.000Z"));
    expect(await oldestPendingAt(db)).toBe("2026-12-06T08:00:00.000Z");
  });

  it("records what the server answered", async () => {
    const a = await enqueue(db, { kind: "sync.ping", payload: 1 });
    const b = await enqueue(db, { kind: "sync.ping", payload: 2 });
    const c = await enqueue(db, { kind: "sync.ping", payload: 3 });
    const done = await applyResults(
      db,
      [
        { op_id: a.opId, status: "applied", duplicate: false, result: { ok: true } },
        { op_id: b.opId, status: "rejected", duplicate: false, error: "No.", code: "unknown_kind" },
        { op_id: c.opId, status: "retry", duplicate: false },
      ],
      at("2026-12-06T10:00:00.000Z")
    );
    expect(done).toBe(2);
    expect((await db.outbox.get(a.opId))?.status).toBe("applied");
    expect((await db.outbox.get(a.opId))?.syncedAt).toBe("2026-12-06T10:00:00.000Z");
    expect(await db.outbox.get(b.opId)).toMatchObject({ status: "rejected", error: "No.", code: "unknown_kind" });
    expect(await db.outbox.get(c.opId)).toMatchObject({ status: "pending", attempts: 1 });
    expect((await pendingOps(db)).map((o) => o.opId)).toEqual([c.opId]);
  });

  it("keeps the id and the staff member it is given", async () => {
    const op = await enqueue(db, { kind: "sale.create", payload: {}, opId: "11111111-1111-4111-8111-111111111111", staffId: "staff-a" });
    expect(op.opId).toBe("11111111-1111-4111-8111-111111111111");
    expect(op.staffId).toBe("staff-a");
    expect((await enqueue(db, { kind: "sync.ping", payload: 1 })).staffId).toBeNull();
  });
});

describe("enqueue while offline too long", () => {
  const H = 3_600_000;
  const T0 = Date.parse("2026-12-01T00:00:00.000Z");
  const after = (h: number) => () => new Date(T0 + h * H);
  const synced = () => setMeta(db, "lastSyncAt", new Date(T0).toISOString());

  it("refuses at the block limit and leaves nothing behind", async () => {
    await synced();
    await expect(enqueue(db, { kind: "sync.ping", payload: 1, apply: async () => void (await db.staff.put({ id: "s", name: "x", role: "cashier", is_active: true, pin_verifier: null, updated_at: "x" })) }, after(72))).rejects.toBeInstanceOf(OfflineBlockedError);
    expect(await pendingCount(db)).toBe(0);
    expect(await db.staff.count()).toBe(0);
    expect(await getMeta<number>(db, "seq")).toBeUndefined();
  });

  it("accepts before the limit and keeps the clock ratchet", async () => {
    await synced();
    const op = await enqueue(db, { kind: "sync.ping", payload: 1 }, after(71));
    expect(op.seq).toBe(1);
    expect(await getMeta<string>(db, "clockSeenAt")).toBe(new Date(T0 + 71 * H).toISOString());
  });

  it("uses the limits the server sent", async () => {
    await synced();
    await setMeta(db, "limits", { warn_h: 6, block_h: 24 });
    await expect(enqueue(db, { kind: "sync.ping", payload: 1 }, after(25))).rejects.toBeInstanceOf(OfflineBlockedError);
  });

  it("is not unblocked by setting the clock back", async () => {
    await synced();
    await setMeta(db, "clockSeenAt", new Date(T0 + 80 * H).toISOString());
    await expect(enqueue(db, { kind: "sync.ping", payload: 1 }, after(1))).rejects.toBeInstanceOf(OfflineBlockedError);
  });

  it("never blocks a till that has not synced yet", async () => {
    const op = await enqueue(db, { kind: "sync.ping", payload: 1 }, after(500));
    expect(op.seq).toBe(1);
  });
});
