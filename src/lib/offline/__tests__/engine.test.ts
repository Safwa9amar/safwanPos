import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { NEEDS_RESYNC, PosLocalDb, getMeta } from "@/lib/offline/db";
import { SyncEngine, nextDelay, startSyncLoop, type SyncLoopEnv } from "@/lib/offline/engine";
import { offlineView } from "@/lib/offline/offline-state";
import { enqueue, pendingCount } from "@/lib/offline/outbox";
import { recordSale } from "@/lib/offline/record-sale";
import { setMeta } from "@/lib/offline/db";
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
  it("writes the daily-money tables a pull sends", async () => {
    const t = transport({
      pull: async () => ({
        ...emptyPull,
        tables: {
          customerPayments: { rows: [{ id: "p1", customer_id: "c1", amount: 60 }], deleted: [], next: null, replace: false },
          expenses: { rows: [{ id: "e1", category_id: "k1", description: "Rent", amount: 100, expense_date: "2026-12-01T00:00:00Z" }], deleted: [], next: null, replace: false },
          expenseCategories: { rows: [{ id: "k1", name: "Rent" }], deleted: [], next: null, replace: false },
          debtSuppliers: { rows: [{ id: "s1", name: "Acme", balance: 5 }], deleted: [], next: null, replace: true },
        },
      }),
    });
    await db.debtSuppliers.put({ id: "old", name: "Gone", phone: null, balance: 1, last_payment_date: null });
    await new SyncEngine(db, t).syncOnce();
    expect((await db.customerPayments.toArray()).map((p) => p.id)).toEqual(["p1"]);
    expect((await db.expenses.toArray()).map((p) => p.id)).toEqual(["e1"]);
    expect((await db.expenseCategories.toArray()).map((p) => p.name)).toEqual(["Rent"]);
    expect((await db.debtSuppliers.toArray()).map((p) => p.id)).toEqual(["s1"]);
  });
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

  it("shows a problem when the oldest operation keeps being answered retry", async () => {
    const op = await enqueue(db, { kind: "sync.ping", payload: 1 });
    await db.outbox.update(op.opId, { attempts: 4 });
    const t = transport({
      push: async (body) => ({ server_now: beatOk.server_now, results: body.ops.map((o): WireResult => ({ op_id: o.op_id, status: "retry", duplicate: false })) }),
    });
    const engine = new SyncEngine(db, t);
    expect(await engine.syncOnce()).toMatchObject({ pending: 1, problem: "server" });
    // clears on the next successful round
    t.push = async (body) => ({ server_now: beatOk.server_now, results: body.ops.map((o): WireResult => ({ op_id: o.op_id, status: "applied", duplicate: false })) });
    expect(await engine.syncOnce()).toMatchObject({ pending: 0, problem: null });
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
    await db.staff.put({ id: "old", name: "Gone", role: "cashier", is_active: true, pin_verifier: null, updated_at: "x" });
    const t = transport({
      pull: async (cursor) => {
        t.cursors.push(cursor);
        return {
          ...emptyPull,
          tables: {
            staff: { rows: [{ id: "s1", name: "Amine", role: "cashier", is_active: true, pin_verifier: null, updated_at: "y" }], deleted: ["old"], next: null, replace: false },
            unknown_future_table: { rows: [{ id: "z" }], deleted: [], next: null, replace: false },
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

  it("sends who made each operation", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1, staffId: "staff-a" });
    const t = transport();
    await new SyncEngine(db, t).syncOnce();
    expect(t.pushed[0].ops[0].staff_id).toBe("staff-a");
  });

  it("follows the pages of a big table and saves the cursor only at the end", async () => {
    const calls: [string | null, { table: string; after: string } | undefined][] = [];
    const t = transport({
      pull: async (cursor, page) => {
        calls.push([cursor, page]);
        const row = (id: string) => ({ id, title: id, image: "", category: "", barcodes: [], price: 1, stock: 1, min_stock: 0, sale_unit: "each", updated_at: "u" });
        if (!page) return { ...emptyPull, tables: { products: { rows: [row("a")], deleted: [], next: "a", replace: false } } };
        if (page.after === "a") return { ...emptyPull, cursor: "IGNORED", tables: { products: { rows: [row("b")], deleted: [], next: "b", replace: false } } };
        return { ...emptyPull, cursor: "IGNORED", tables: { products: { rows: [row("c")], deleted: [], next: null, replace: false } } };
      },
    });
    await new SyncEngine(db, t).syncOnce();
    expect((await db.products.toArray()).map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(calls).toEqual([[null, undefined], [null, { table: "products", after: "a" }], [null, { table: "products", after: "b" }]]);
    expect(await getMeta<string>(db, "cursor")).toBe(emptyPull.cursor);
  });

  it("replaces a small table wholesale", async () => {
    await db.packs.put({ id: "old" } as never);
    const t = transport({
      pull: async () => ({ ...emptyPull, tables: { packs: { rows: [{ id: "new" }], deleted: [], next: null, replace: true } } }),
    });
    await new SyncEngine(db, t).syncOnce();
    expect((await db.packs.toArray()).map((p) => p.id)).toEqual(["new"]);
  });
});

describe("clock and heartbeat", () => {
  const clock = (iso: string) => () => new Date(iso);
  it("sends the language and stores the clock skew (Blink minus this PC)", async () => {
    const beats: unknown[] = [];
    const t = transport({ beat: async (b) => (beats.push(b), { ...beatOk, server_now: "2026-12-06T10:02:00.000Z" }) });
    await new SyncEngine(db, t, { now: clock("2026-12-06T10:00:00.000Z"), lang: () => "fr" }).syncOnce();
    expect(beats[0]).toMatchObject({ lang: "fr" });
    expect(await getMeta<number>(db, "clockSkewMs")).toBe(120_000);
  });

  it("keeps the latest clock reading and never goes back", async () => {
    await new SyncEngine(db, transport(), { now: clock("2026-12-06T10:00:00.000Z") }).syncOnce();
    await new SyncEngine(db, transport(), { now: clock("2026-12-01T10:00:00.000Z") }).syncOnce();
    expect(await getMeta<string>(db, "clockSeenAt")).toBe("2026-12-06T10:00:00.000Z");
  });

  it("stamps lastSyncAt with Blink's clock, not the PC's", async () => {
    const state = await new SyncEngine(db, transport(), { now: clock("2026-12-09T10:00:00.000Z") }).syncOnce();
    expect(state.lastSyncAt).toBe("2026-12-06T10:00:00.000Z");
    expect(await getMeta<string>(db, "lastSyncAt")).toBe("2026-12-06T10:00:00.000Z");
  });

  it("a clock set forward, a sync, then the clock set back does not leave the till looking synced for days", async () => {
    // The PC clock jumps 3 days ahead and a sync runs; Blink says it is really 2026-12-06 10:00.
    await new SyncEngine(db, transport(), { now: clock("2026-12-09T10:00:00.000Z") }).syncOnce();
    expect(await getMeta<string>(db, "clockSeenAt")).toBe("2026-12-06T10:05:00.000Z");
    const view = offlineView({
      lastSyncAt: (await getMeta<string>(db, "lastSyncAt")) ?? null,
      clockSeenAt: (await getMeta<string>(db, "clockSeenAt")) ?? null,
      now: new Date("2026-12-06T10:10:00.000Z"),
      pending: 0,
      online: false,
    });
    expect(view.ageMs).toBe(10 * 60_000);
  });
});

describe("nextDelay", () => {
  const base = { connectivity: "online", pending: 0, problem: null } as const;
  it("checks every 2 minutes when idle and every 30 seconds with a queue", () => {
    expect(nextDelay({ ...base }, 0)).toBe(120_000);
    expect(nextDelay({ ...base, pending: 4 }, 0)).toBe(30_000);
  });
  it("when Blink is unreachable retries every 15 s for 5 minutes, then every 60 s, however many failures", () => {
    const off = { ...base, connectivity: "offline" } as const;
    expect([1, 2, 9, 50].map((f) => nextDelay(off, f, 0))).toEqual([15_000, 15_000, 15_000, 15_000]);
    expect(nextDelay({ ...off, pending: 3 }, 4, 299_999)).toBe(15_000);
    expect(nextDelay(off, 30, 300_000)).toBe(60_000);
    expect(nextDelay({ ...off, pending: 3 }, 30, 3_600_000)).toBe(60_000);
  });
  it("keeps the long backoff for auth / locked / retired problems", () => {
    const bad = { ...base, problem: "auth" } as const;
    expect([1, 2, 3, 4, 5, 9].map((f) => nextDelay(bad, f, 0))).toEqual([2_000, 5_000, 15_000, 60_000, 300_000, 300_000]);
  });
});

describe("sync loop", () => {
  function fakeEnv(locks: SyncLoopEnv["locks"]) {
    const delays: number[] = [];
    let release!: () => void;
    // Resolves when the loop has scheduled its next step, i.e. when the first step is over (no real timer involved).
    const scheduled = new Promise<void>((r) => (release = r));
    const env: SyncLoopEnv = {
      locks,
      setTimeout: (_fn, ms) => {
        delays.push(ms);
        release();
        return delays.length;
      },
      clearTimeout: () => undefined,
    };
    return { env, delays, scheduled };
  }

  it("refreshes the count and retries in 5 s when the lock is busy", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    const t = transport();
    const engine = new SyncEngine(db, t);
    const { env, delays, scheduled } = fakeEnv({ request: async (_n, _o, cb) => cb(null) });
    const loop = startSyncLoop(engine, "lock", env);
    await scheduled;
    expect(delays).toEqual([5_000]);
    expect(engine.getState().pending).toBe(1);
    expect(t.pushed).toHaveLength(0);
    loop.stop();
  });

  it("still syncs and reschedules when the lock request rejects", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    const t = transport();
    const engine = new SyncEngine(db, t);
    const { env, delays, scheduled } = fakeEnv({
      request: async () => {
        throw new DOMException("denied", "SecurityError");
      },
    });
    const loop = startSyncLoop(engine, "lock", env);
    await scheduled;
    expect(t.pushed).toHaveLength(1);
    expect(delays).toEqual([120_000]);
    loop.stop();
  });

  it("retries at once on focus, online and becoming visible", async () => {
    const engine = new SyncEngine(db, transport());
    const spy = vi.spyOn(engine, "syncOnce");
    const handlers: Record<string, () => void> = {};
    const target = (store: Record<string, () => void>) => ({ addEventListener: (t: string, f: () => void) => (store[t] = f), removeEventListener: () => undefined });
    const docHandlers: Record<string, () => void> = {};
    const { env, scheduled } = fakeEnv(undefined);
    env.win = target(handlers);
    env.doc = { ...target(docHandlers), visibilityState: "visible" };
    const loop = startSyncLoop(engine, "lock", env);
    await scheduled;
    const before = spy.mock.calls.length;
    expect(Object.keys(handlers).sort()).toEqual(["focus", "online"]);
    for (const fire of [handlers.focus, handlers.online, docHandlers.visibilitychange]) {
      const n = spy.mock.calls.length;
      fire();
      await vi.waitFor(() => expect(spy.mock.calls.length).toBe(n + 1));
    }
    expect(spy.mock.calls.length).toBe(before + 3);
    loop.stop();
  });

  it("reschedules even if the round throws", async () => {
    const engine = new SyncEngine(db, transport());
    vi.spyOn(engine, "syncOnce").mockRejectedValue(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { env, delays, scheduled } = fakeEnv(undefined);
    const loop = startSyncLoop(engine, "lock", env);
    await scheduled;
    expect(delays).toHaveLength(1);
    loop.stop();
  });
});

const product = (stock: number) => ({ id: "p1", title: "Milk", image: "", category: "", barcodes: [], price: 110, stock, min_stock: 0, sale_unit: "each", updated_at: "u2" });
const pullWith = (tables: PullResponse["tables"], extra: Partial<PullResponse> = {}): PullResponse => ({ ...emptyPull, tables, ...extra });
const rows = (r: Record<string, unknown>[], replace = false) => ({ rows: r, deleted: [], next: null, replace });

async function seedSale(paymentType: "CASH" | "CREDIT" = "CASH") {
  await setMeta(db, "device", { id: "d", code: 2, name: "Till 2", retired: false });
  await db.products.put({ ...product(8), updated_at: "u1" });
  await db.customers.put({ id: "c1", name: "Karim", phone: null, balance: 100, credit_limit: null, updated_at: "u1" });
  const customer = { id: "c1", name: "Karim", phone: null, balance: 100, creditLimit: null } as never;
  return (await recordSale(db, { items: [{ productId: "p1", name: "Milk", price: 110, quantity: 2, stock: 8, unit: "EACH" }], paymentType, customer: paymentType === "CREDIT" ? customer : null, amountPaid: 0, cashier: { id: null, name: "A" } })).sale.id;
}

describe("sync engine: contract with the server", () => {
  it("sends how many times an operation was already tried", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    const t = transport({ push: async (b) => ({ server_now: "x", results: b.ops.map((o): WireResult => ({ op_id: o.op_id, status: "retry", duplicate: false })) }) });
    const engine = new SyncEngine(db, t);
    await engine.syncOnce();
    const seen: number[] = [];
    const t2 = transport({ push: async (b) => { seen.push(...b.ops.map((o) => o.attempts)); return { server_now: "x", results: [] }; } });
    await new SyncEngine(db, t2).syncOnce();
    expect(seen).toEqual([1]);
  });

  it("a pull keeps the effect of an operation still waiting (server value minus what is waiting)", async () => {
    await seedSale("CREDIT");
    const t = transport({
      push: async () => ({ server_now: "x", results: [] }), // the server is not answering: the sale stays pending
      pull: async () => pullWith({ products: rows([product(8)]), customers: rows([{ id: "c1", name: "Karim", phone: null, balance: 100, credit_limit: null, updated_at: "u2" }]) }),
    });
    await new SyncEngine(db, t).syncOnce();
    expect((await db.products.get("p1"))?.stock).toBe(6);
    expect((await db.customers.get("c1"))?.balance).toBe(320);
  });

  it("does not re-apply an operation the server already has", async () => {
    await seedSale();
    const t = transport({ pull: async () => pullWith({ products: rows([product(6)]) }) });
    await new SyncEngine(db, t).syncOnce();
    expect((await db.products.get("p1"))?.stock).toBe(6);
  });

  it("does not touch products the pull did not send", async () => {
    await seedSale();
    const t = transport({ push: async () => ({ server_now: "x", results: [] }) });
    await new SyncEngine(db, t).syncOnce();
    expect((await db.products.get("p1"))?.stock).toBe(6);
  });

  it("undoes a sale the server refuses and counts it", async () => {
    const saleId = await seedSale("CREDIT");
    const t = transport({ push: async (b) => ({ server_now: "x", results: b.ops.map((o): WireResult => ({ op_id: o.op_id, status: "rejected", duplicate: false, code: "bad", error: "no" })) }) });
    const state = await new SyncEngine(db, t).syncOnce();
    expect((await db.products.get("p1"))?.stock).toBe(8);
    expect((await db.customers.get("c1"))?.balance).toBe(100);
    expect((await db.sales.get(saleId))?.refused).toEqual({ code: "bad", error: "no" });
    expect(state.refusedTotal).toBe(1);
  });

  it("resync: clears the delta tables and the cursor, pulls again from scratch, once", async () => {
    await setMeta(db, "cursor", "old");
    await db.products.put({ ...product(1), id: "gone" });
    const t = transport();
    let calls = 0;
    t.pull = async (cursor) => {
      t.cursors.push(cursor);
      calls++;
      return calls === 1 ? pullWith({}, { resync: true, cursor: "never-saved" }) : pullWith({ products: rows([product(5)]) }, { cursor: "fresh" });
    };
    await new SyncEngine(db, t).syncOnce();
    expect(t.cursors).toEqual(["old", null]);
    expect(await db.products.toArray()).toEqual([product(5)]);
    expect(await getMeta(db, "cursor")).toBe("fresh");
  });

  it("needsResync: downloads everything first, then replaces the copy, keeps the cursor readable until then, and clears the flag", async () => {
    await setMeta(db, "cursor", "old");
    await setMeta(db, NEEDS_RESYNC, true);
    await db.products.put({ ...product(1), id: "gone" });
    const t = transport();
    t.pull = async (cursor) => {
      t.cursors.push(cursor);
      return pullWith({ products: rows([product(5)]) }, { cursor: "fresh" });
    };
    await new SyncEngine(db, t).syncOnce();
    expect(t.cursors).toEqual([null]);
    expect(await db.products.toArray()).toEqual([product(5)]);
    expect(await getMeta(db, "cursor")).toBe("fresh");
    expect(await getMeta(db, NEEDS_RESYNC)).toBeUndefined();
  });

  it("needsResync: a failed download leaves the old copy, the cursor and the flag alone", async () => {
    await setMeta(db, "cursor", "old");
    await setMeta(db, NEEDS_RESYNC, true);
    await db.products.put({ ...product(1), id: "keep" });
    const t = transport();
    t.pull = async () => {
      throw new TransportError("offline", 0, "down");
    };
    await new SyncEngine(db, t).syncOnce();
    expect((await db.products.toArray()).map((p) => p.id)).toEqual(["keep"]);
    expect(await getMeta(db, "cursor")).toBe("old");
    expect(await getMeta(db, NEEDS_RESYNC)).toBe(true);
  });

  it("resync: re-applies what is waiting, and a second resync in the same round is a problem, not a loop", async () => {
    await seedSale();
    const ok = transport({ push: async () => ({ server_now: "x", results: [] }) });
    let calls = 0;
    ok.pull = async () => (++calls === 1 ? pullWith({}, { resync: true }) : pullWith({ products: rows([product(8)]) }));
    await new SyncEngine(db, ok).syncOnce();
    expect((await db.products.get("p1"))?.stock).toBe(6);

    const loop = transport({ pull: async () => pullWith({}, { resync: true }) });
    const state = await new SyncEngine(db, loop).syncOnce();
    expect(state.problem).toBe("server");
  });

  it("prunes local sales older than 90 days once they are no longer waiting", async () => {
    const old = await seedSale();
    await db.sales.update(old, { saleDate: new Date(Date.now() - 100 * 86_400_000) });
    const t = transport();
    await new SyncEngine(db, t).syncOnce();
    expect(await db.sales.get(old)).toBeUndefined();
  });
});

describe("a customer the server merged", () => {
  it("re-points the payment and the waiting operations at the survivor when customer.create answers another id", async () => {
    const { upsertCustomer, addPayment } = await import("@/lib/offline/customer-writes");
    const ctx = { db, staffId: null, userName: "h", role: "owner", t: (k: string) => k, now: () => new Date("2026-12-06T10:00:00.000Z") };
    await upsertCustomer(ctx, { name: "Amine" });
    const mine = (await db.customers.toArray())[0];
    await addPayment(ctx, { customerId: mine.id, amount: "20" });
    await db.customers.put({ id: "real", name: "Amine", phone: null, balance: 50, credit_limit: null, updated_at: "x" });
    const t = transport({
      push: async (b) => ({ server_now: "x", results: b.ops.filter((o) => o.kind === "customer.create").map((o): WireResult => ({ op_id: o.op_id, status: "applied", duplicate: false, result: { customer_id: "real", client_id: mine.id } })) }),
    });
    await new SyncEngine(db, t).syncOnce();
    expect(await db.customers.get(mine.id)).toBeUndefined();
    expect((await db.customerPayments.toArray())[0].customer_id).toBe("real");
    const pay = (await db.outbox.toArray()).find((o) => o.kind === "customer.payment")!;
    expect(pay.payload).toMatchObject({ customer_id: "real" });
    expect((await db.customers.get("real"))?.balance).toBe(30);
  });
});

describe("contract: attempts and a product create that merged", () => {
  it("sends the real attempts of a waiting op, and counts one more for each retry", async () => {
    const saleId = await seedSale();
    const seen: number[] = [];
    const t = transport({ push: async (b) => ({ server_now: "x", results: b.ops.map((o): WireResult => { seen.push(o.attempts); return { op_id: o.op_id, status: "retry", duplicate: false }; }) }) });
    await new SyncEngine(db, t).syncOnce();
    await new SyncEngine(db, t).syncOnce();
    expect(seen).toEqual([0, 1]);
    expect((await db.outbox.get(saleId))?.attempts).toBe(2);
  });
  it("re-keys a product the till created when the server answers with the winner's id", async () => {
    await db.products.put({ id: "mine", title: "Rice", image: "", category: "", barcodes: ["9"], price: 10, stock: 1, min_stock: 0, sale_unit: "each", updated_at: "u" });
    await enqueue(db, { kind: "product.create", payload: { product_id: "mine" }, staffId: null }, () => new Date());
    await enqueue(db, { kind: "stock.adjust", payload: { product_id: "mine", direction: "in", qty: 1, sub_reason: "found" }, staffId: null }, () => new Date());
    const t = transport({ push: async (b) => ({ server_now: "x", results: b.ops.filter((o) => o.kind === "product.create").map((o): WireResult => ({ op_id: o.op_id, status: "applied", duplicate: false, result: { product_id: "winner", merged: true } })) }) });
    await new SyncEngine(db, t).syncOnce();
    expect(await db.products.get("mine")).toBeUndefined();
    expect((await db.products.get("winner"))?.title).toBe("Rice");
    expect((await db.outbox.toArray()).find((o) => o.kind === "stock.adjust")?.payload).toMatchObject({ product_id: "winner" });
  });
});

describe("suppliers in the sync round", () => {
  it("pulls the supplier tables, and a full download replaces them", async () => {
    const t = transport();
    t.pull = async () => pullWith({ suppliers: rows([{ id: "s1", name: "Acme", balance: 5 }]), supplier_payments: rows([{ id: "p1", supplier_id: "s1", amount: 5 }]) }, { cursor: "c1" });
    await new SyncEngine(db, t).syncOnce();
    expect((await db.suppliers.toArray()).map((x) => x.id)).toEqual(["s1"]);
    expect((await db.supplier_payments.toArray()).map((x) => x.id)).toEqual(["p1"]);
    await db.suppliers.put({ id: "stale", name: "Old" } as never);
    await setMeta(db, NEEDS_RESYNC, true);
    await new SyncEngine(db, t).syncOnce();
    expect((await db.suppliers.toArray()).map((x) => x.id)).toEqual(["s1"]);
  });
  it("re-points payments and waiting purchase orders when the server merges a supplier made here", async () => {
    const { createSupplierLocal, addSupplierPaymentLocal } = await import("@/lib/offline/supplier-ops");
    const { createPurchaseOrderLocal } = await import("@/lib/offline/purchase-ops");
    const made = await createSupplierLocal(db, { name: "Acme", phone: "1", status: "ACTIVE" }, { staffId: null });
    if (!made.success) throw new Error("x");
    await db.products.put({ id: "p9", title: "Milk", image: "", category: "", barcodes: [], price: 1, stock: 0, min_stock: 0, sale_unit: "each", updated_at: "u" });
    await addSupplierPaymentLocal(db, made.id, 10, null, { staffId: null });
    await createPurchaseOrderLocal(db, { supplierId: made.id, receiveNow: false, items: [{ productId: "p9", quantity: 1, costPrice: 1 }] }, { staffId: null });
    await db.suppliers.put({ id: "real", name: "Acme", phone: "1", status: "active", balance: 0 } as never);
    const t = transport({
      push: async (b) => ({ server_now: "x", results: b.ops.filter((o) => o.kind === "supplier.create").map((o): WireResult => ({ op_id: o.op_id, status: "applied", duplicate: false, result: { supplier_id: "real", merged: true } })) }),
    });
    await new SyncEngine(db, t).syncOnce();
    expect(await db.suppliers.get(made.id)).toBeUndefined();
    expect((await db.supplier_payments.toArray())[0].supplier_id).toBe("real");
    const ops = await db.outbox.toArray();
    expect(ops.find((o) => o.kind === "supplier.payment.create")?.payload).toMatchObject({ supplier_id: "real" });
    expect(ops.find((o) => o.kind === "po.create")?.payload).toMatchObject({ supplier_id: "real" });
  });
});

describe("a batch the server answers 400", () => {
  it("sets aside the op it cannot read, undoes it, and sends the rest in order", async () => {
    const a = await enqueue(db, { kind: "sync.ping", payload: 1 });
    const bad = await enqueue(db, { kind: "sync.ping", payload: "bad" });
    const c = await enqueue(db, { kind: "sync.ping", payload: 3 });
    const sentIds: string[][] = [];
    const t = transport({
      push: async (body) => {
        sentIds.push(body.ops.map((o) => o.op_id));
        if (body.ops.some((o) => o.op_id === bad.opId)) throw new TransportError("server", 400, "Invalid body");
        return { server_now: beatOk.server_now, results: body.ops.map((o): WireResult => ({ op_id: o.op_id, status: "applied", duplicate: false })) };
      },
    });
    const state = await new SyncEngine(db, t).syncOnce();
    expect(await pendingCount(db)).toBe(0);
    expect((await db.outbox.get(bad.opId))?.status).toBe("rejected");
    expect((await db.outbox.get(bad.opId))?.code).toBe("till_unreadable");
    expect((await db.outbox.get(a.opId))?.status).toBe("applied");
    expect((await db.outbox.get(c.opId))?.status).toBe("applied");
    expect(state.refusedTotal).toBe(1);
    expect(state.problem).toBeNull();
  });

  it("does not quarantine anything when every op fails (the request itself is wrong)", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    await enqueue(db, { kind: "sync.ping", payload: 2 });
    const t = transport({ push: async () => { throw new TransportError("server", 400, "Invalid body"); } });
    const state = await new SyncEngine(db, t).syncOnce();
    expect(await pendingCount(db)).toBe(2);
    expect(state.problem).toBe("server");
  });
});

describe("a paged resync", () => {
  it("leaves the old copy and cursor alone when page 2 fails, and swaps everything in one go when it works", async () => {
    await db.products.put({ id: "old", title: "Old", image: "", category: "", barcodes: [], price: 1, stock: 1, min_stock: 0, sale_unit: "each", updated_at: "u" });
    await setMeta(db, "cursor", "old-cursor");
    const first: PullResponse = { ...emptyPull, tables: { products: { rows: [{ id: "n1", title: "N1", barcodes: [] }], deleted: [], next: "n1", replace: true } } };
    const page2: PullResponse = { ...emptyPull, tables: { products: { rows: [{ id: "n2", title: "N2", barcodes: [] }], deleted: [], next: null, replace: false } } };
    let fail = true;
    const t = transport({
      pull: async (cursor, page) => {
        if (cursor === "old-cursor") return { ...emptyPull, resync: true };
        if (page) {
          if (fail) throw new TransportError("offline", 0, "dropped");
          return page2;
        }
        return first;
      },
    });
    const engine = new SyncEngine(db, t);
    await engine.syncOnce();
    expect((await db.products.toArray()).map((p) => p.id)).toEqual(["old"]);
    expect(await getMeta<string>(db, "cursor")).toBe("old-cursor");
    fail = false;
    await engine.syncOnce();
    expect((await db.products.toArray()).map((p) => p.id).sort()).toEqual(["n1", "n2"]);
    expect(await getMeta<string>(db, "cursor")).toBe(emptyPull.cursor);
  });
});

