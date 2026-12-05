import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, getMeta } from "@/lib/offline/db";
import { SyncEngine, nextDelay } from "@/lib/offline/engine";
import { enqueue, pendingCount } from "@/lib/offline/outbox";
import { TransportError, type SyncTransport } from "@/lib/offline/transport";
import type { PullResponse, PushBody, WireResult } from "@/lib/offline/types";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`engine-${++n}`);
});

const beatOk = { server_now: "2026-12-06T10:00:00.000Z", limits: { warn_h: 12, block_h: 72 }, device: { id: "d", code: 2, name: "Till 2", retired: false } };
const emptyPull: PullResponse = { server_now: "2026-12-06T10:00:00.000Z", cursor: "2026-12-06T09:59:55.000Z", tables: {} };

function transport(over: Partial<SyncTransport> = {}): SyncTransport & { pushed: PushBody[]; cursors: (string | null)[] } {
  const pushed: PushBody[] = [];
  const cursors: (string | null)[] = [];
  return {
    pushed,
    cursors,
    beat: async () => beatOk,
    push: async (body) => {
      pushed.push(body);
      return { server_now: beatOk.server_now, results: body.ops.map((o): WireResult => ({ op_id: o.op_id, status: "applied", duplicate: false })) };
    },
    pull: async (cursor) => {
      cursors.push(cursor);
      return emptyPull;
    },
    ...over,
  };
}

describe("sync engine", () => {
  it("sends everything waiting, in order, then reports synced", async () => {
    for (let i = 1; i <= 3; i++) await enqueue(db, { kind: "sync.ping", payload: i });
    const t = transport();
    const state = await new SyncEngine(db, t).syncOnce();
    expect(t.pushed).toHaveLength(1);
    expect(t.pushed[0].ops.map((o) => o.seq)).toEqual([1, 2, 3]);
    expect(await pendingCount(db)).toBe(0);
    expect(state).toMatchObject({ connectivity: "online", phase: "idle", pending: 0, problem: null, device: { code: 2, name: "Till 2" } });
    expect(state.lastSyncAt).not.toBeNull();
  });

  it("sends a long queue in batches of 50", async () => {
    for (let i = 1; i <= 120; i++) await enqueue(db, { kind: "sync.ping", payload: i });
    const t = transport();
    await new SyncEngine(db, t).syncOnce();
    expect(t.pushed.map((p) => p.ops.length)).toEqual([50, 50, 20]);
  });

  it("keeps the queue when there is no internet", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    const t = transport({
      beat: async () => {
        throw new TransportError("offline", 0, "down");
      },
    });
    const state = await new SyncEngine(db, t).syncOnce();
    expect(state).toMatchObject({ connectivity: "offline", pending: 1, problem: null });
    expect(t.pushed).toHaveLength(0);
  });

  it("stops this round when the server says retry, without losing anything", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    await enqueue(db, { kind: "sync.ping", payload: 2 });
    const t = transport({
      push: async (body) => ({
        server_now: beatOk.server_now,
        results: body.ops.map((o, i): WireResult => ({ op_id: o.op_id, status: i === 0 ? "applied" : "retry", duplicate: false })),
      }),
    });
    const state = await new SyncEngine(db, t).syncOnce();
    expect(state.pending).toBe(1);
    expect(state.connectivity).toBe("online");
  });

  it("shows a sign-in problem as a problem, not as offline", async () => {
    const t = transport({
      beat: async () => {
        throw new TransportError("auth", 401, "signed out");
      },
    });
    expect(await new SyncEngine(db, t).syncOnce()).toMatchObject({ connectivity: "online", problem: "auth" });
  });

  it("copies pulled rows, removes deleted ones and remembers the cursor", async () => {
    await db.staff.put({ id: "old", name: "Gone", role: "cashier", is_active: true, updated_at: "x" });
    const t = transport({
      pull: async (cursor) => {
        t.cursors.push(cursor);
        return {
          ...emptyPull,
          tables: {
            staff: { rows: [{ id: "s1", name: "Amine", role: "cashier", is_active: true, updated_at: "y" }], deleted: ["old"] },
            unknown_future_table: { rows: [{ id: "z" }], deleted: [] },
          },
        };
      },
    });
    const engine = new SyncEngine(db, t);
    await engine.syncOnce();
    expect((await db.staff.toArray()).map((s) => s.id)).toEqual(["s1"]);
    expect(await getMeta<string>(db, "cursor")).toBe(emptyPull.cursor);
    await engine.syncOnce();
    expect(t.cursors).toEqual([null, emptyPull.cursor]);
  });

  it("runs one sync at a time", async () => {
    const t = transport();
    const engine = new SyncEngine(db, t);
    const [a, b] = await Promise.all([engine.syncOnce(), engine.syncOnce()]);
    expect(a).toBe(b);
    expect(t.cursors).toHaveLength(1);
  });

  it("tells listeners about progress", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    const engine = new SyncEngine(db, transport());
    const phases: string[] = [];
    engine.subscribe((s) => phases.push(s.phase));
    await engine.syncOnce();
    expect(phases).toContain("pushing");
    expect(phases.at(-1)).toBe("idle");
  });
});

describe("nextDelay", () => {
  const base = { connectivity: "online", pending: 0, problem: null } as const;
  it("checks every 2 minutes when idle and every 30 seconds with a queue", () => {
    expect(nextDelay({ ...base }, 0)).toBe(120_000);
    expect(nextDelay({ ...base, pending: 4 }, 0)).toBe(30_000);
  });
  it("backs off when offline: 2 s, 5 s, 15 s, 1 min, then 5 min", () => {
    const off = { ...base, connectivity: "offline" } as const;
    expect([1, 2, 3, 4, 5, 9].map((f) => nextDelay(off, f))).toEqual([2_000, 5_000, 15_000, 60_000, 300_000, 300_000]);
  });
});
