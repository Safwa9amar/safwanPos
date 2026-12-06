import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { cancelFailKey } from "@/lib/offline/repairs-refusals";
import { markSending } from "@/lib/offline/outbox";
import enRepairs from "@/locales/en/area-repairs.json";
import frRepairs from "@/locales/fr/area-repairs.json";
import arRepairs from "@/locales/ar/area-repairs.json";
import { dismissApiCall, queueApiCall, type ApiCallEnv } from "@/lib/offline/api-call";
import { PosLocalDb } from "@/lib/offline/db";
import { SyncEngine } from "@/lib/offline/engine";
import { fxKey } from "@/lib/offline/effects";
import {
  addPartCall,
  collectCall,
  collectPlan,
  createPurchaseCall,
  createTicketCall,
  depositCall,
  noteCall,
  statusCall,
  tmpiId,
  toQueueInput,
  type CallCtx,
  type RepairCall,
} from "@/lib/offline/repairs-calls";
import {
  REPAIRS_LIST_KEY,
  REPAIRS_MIN_ROLE,
  REPAIRS_PURCHASES_KEY,
  REPAIRS_REFS_KEY,
  hydrateDetail,
  matchesTicketQuery,
  repairItemKey,
  resolveTempId,
  ticketQuery,
  type RepairDetailWire,
  type RepairListData,
} from "@/lib/offline/repairs-data";
import { cancelOfflineTicket, cancelPendingCall, dependentsOf, ensureRefsSnapshot, pendingCustomerIds, pendingNewStores, pendingRepairOpIds } from "@/lib/offline/repairs-queue";
import { customerCreateOpOf, earlierOpsOfTicket, queueWithNeeds, refusedCreateOf, refusedOpsOfTicket, ticketsWithWaitingChanges } from "@/lib/offline/repairs-tickets";
import { putSnapshot, readSnapshotView, scrubSnapshots } from "@/lib/offline/snapshots";
import type { SyncTransport } from "@/lib/offline/transport";
import type { OutboxOp, PullResponse, PushBody, WireResult } from "@/lib/offline/types";
import { parseTicketQuery } from "@/lib/repairs";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`repairs-${++n}`);
});

const ctx: CallCtx = { now: new Date("2026-12-06T10:00:00.000Z"), staffName: "Samir" };
const env = (over: Partial<ApiCallEnv> = {}): ApiCallEnv => ({ db, online: false, staffId: null, ...over });
const op = async (id: string) => (await db.outbox.get(id)) as OutboxOp;
const list = async () => (await readSnapshotView<RepairListData>(db, REPAIRS_LIST_KEY, "owner"))!.data;
const item = async (id: string) => (await readSnapshotView<RepairDetailWire>(db, repairItemKey(id), "owner"))?.data;

const baseList: RepairListData = { rows: [], trimmed: false, total: 0 };
const send = (call: RepairCall) => queueApiCall(env(), toQueueInput(call));

/** What `createTicket` of the hook does offline: refs map, seeded ticket page, the queued call. */
async function createOffline(opId: string, over: Partial<Parameters<typeof createTicketCall>[0]> = {}) {
  const c = createTicketCall({ customerName: "Sara", customerPhone: "0666123456", deviceModel: "Galaxy S9", reportedProblem: "Screen", warrantyDays: 30, deposit: 0, depositMethod: "CASH", laborCost: 1000, ...over }, null, opId, ctx);
  await ensureRefsSnapshot(db);
  await putSnapshot(db, repairItemKey(c.tempId), c.seed, { minRole: REPAIRS_MIN_ROLE });
  const r = await send(c);
  if (r.status !== "queued") throw new Error("expected queued");
  return c;
}

const beatOk = { server_now: "2026-12-06T10:00:00.000Z", limits: { warn_h: 12, block_h: 72 }, device: { id: "d", code: 2, name: "Till 2", retired: false } };
const emptyPull: PullResponse = { server_now: "2026-12-06T10:00:00.000Z", cursor: "c", tables: {} };
const transport = (answer: (o: PushBody["ops"][number]) => Partial<WireResult>): SyncTransport & { pushed: PushBody[] } => {
  const pushed: PushBody[] = [];
  return {
    pushed,
    beat: async () => beatOk,
    push: async (body) => {
      pushed.push(body);
      return { server_now: beatOk.server_now, results: body.ops.map((o): WireResult => ({ op_id: o.op_id, status: "applied", duplicate: false, ...answer(o) })) };
    },
    pull: async () => emptyPull,
  };
};

const OP = "6f1c9a2e-1111-4222-8333-444455556666";
const OP2 = "7a2d0b3f-1111-4222-8333-444455556666";
const OP3 = "8b3e1c40-1111-4222-8333-444455556666";
const OP4 = "9c4f2d51-1111-4222-8333-444455556666";

describe("a ticket made offline, then worked on", () => {
  beforeEach(async () => {
    await putSnapshot(db, REPAIRS_LIST_KEY, baseList, { minRole: REPAIRS_MIN_ROLE });
    await putSnapshot(db, REPAIRS_PURCHASES_KEY, { purchases: [], stores: [], openJobs: [] }, { minRole: REPAIRS_MIN_ROLE });
  });

  it("shows the new ticket in the list at once with its provisional reference, and queues one labelled call", async () => {
    const c = await createOffline(OP);
    const rows = (await list()).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: c.tempId, ticketNumber: null, ticketRef: c.seed.ticketRef, customerName: "Sara" });
    expect((await item(c.tempId))?.ticketRef).toBe(c.seed.ticketRef);
    const queued = await op(OP);
    expect(queued).toMatchObject({ kind: "api.call", status: "pending", payload: { method: "POST", path: "/pos/repairs" }, label: { key: "repairs.sync.create", params: { name: "Sara", device: "Galaxy S9" } }, needs: [] });
    expect(JSON.stringify(queued.payload)).not.toContain("tmp_");
  });

  it("follow-ups on it (status, note, part, deposit) name the new ticket through the create op and wait behind it", async () => {
    const c = await createOffline(OP);
    const seed = (await item(c.tempId))!;
    await send(statusCall(seed, "READY", undefined, OP2, ctx));
    await send(noteCall((await item(c.tempId))!, "Customer called", OP3, ctx));
    await send(addPartCall(seed, { source: "manual", description: "Glue", quantity: 1, unitCost: 50, unitPrice: 100 }, OP4, ctx));
    for (const id of [OP2, OP3, OP4]) {
      const o = await op(id);
      expect(o.needs).toEqual([OP]);
      expect((o.payload as { path: string }).path).toContain(`{{op:${OP}:job_id}}`);
      expect(JSON.stringify(o.payload)).not.toContain("tmp_");
    }
    // the pages show the changes at once
    expect((await item(c.tempId))).toMatchObject({ status: "READY" });
    expect((await item(c.tempId))!.events.map((e) => e.status)).toEqual(["READY", "READY", "RECEIVED"]);
    expect((await item(c.tempId))!.parts).toHaveLength(1);
    expect((await list()).rows[0]).toMatchObject({ status: "READY" });
    // and the engine sends them in order with the dependency
    const t = transport((o) => (o.op_id === OP ? { result: { job_id: "real-job" } } : { result: { success: true } }));
    await new SyncEngine(db, t).syncOnce();
    expect(t.pushed[0].ops.map((o) => o.op_id)).toEqual([OP, OP2, OP3, OP4]);
    expect(t.pushed[0].ops[1].needs).toEqual([OP]);
  });

  it("when the create is applied the real id replaces the temp one everywhere, and the ticket is found by its reference before and after", async () => {
    const c = await createOffline(OP);
    const ref = c.seed.ticketRef!;
    await send(statusCall((await item(c.tempId))!, "IN_REPAIR", undefined, OP2, ctx));
    const refsBefore = (await readSnapshotView<Record<string, string>>(db, REPAIRS_REFS_KEY, "owner"))!.data;
    expect(matchesTicketQuery({ id: c.tempId, ticketNumber: null, ticketRef: ref }, ticketQuery(ref.toLowerCase(), refsBefore, parseTicketQuery))).toBe(true);

    await new SyncEngine(db, transport((o) => (o.op_id === OP ? { result: { job_id: "real-job" } } : { status: "retry" }))).syncOnce();
    expect((await op(OP)).status).toBe("applied");
    expect(await db.snapshots.get(repairItemKey(c.tempId))).toBeUndefined();
    const real = (await item("real-job"))!;
    expect(real).toMatchObject({ id: "real-job", status: "IN_REPAIR" });
    // the waiting follow-up now points at the real id
    expect(JSON.stringify((await db.meta.get(fxKey(OP2)))!.value)).not.toContain("tmp_");
    // everything that carried the number is marked to be refetched: the real number replaces the provisional one
    for (const key of [REPAIRS_LIST_KEY, "repairs.item.real-job", REPAIRS_PURCHASES_KEY]) expect((await db.snapshots.get(key))!.staleAt, key).toBeTruthy();
    // the typed reference still leads to the real ticket (the server's list has a real number and no reference by then)
    const refs = (await readSnapshotView<Record<string, string>>(db, REPAIRS_REFS_KEY, "owner"))!.data;
    expect(matchesTicketQuery({ id: "real-job", ticketNumber: 57, ticketRef: null }, ticketQuery(ref, refs, parseTicketQuery))).toBe(true);
    expect(resolveTempId(refs, c.tempId)).toBe("real-job"); // a page still open on the temp URL can move to the real one
  });

  it("a refused part disappears from the ticket and stays in the queue with the label and the server's reason", async () => {
    await putSnapshot(db, REPAIRS_LIST_KEY, { rows: [], trimmed: false, total: 0 }, { minRole: REPAIRS_MIN_ROLE });
    const c = await createOffline(OP);
    const seed = (await item(c.tempId))!;
    await send(addPartCall(seed, { source: "inventory", productId: "p1", description: "Battery", quantity: 5, unitPrice: 700, unitCost: 400 }, OP2, ctx));
    expect((await item(c.tempId))!.parts).toHaveLength(1);
    await new SyncEngine(db, transport((o) => (o.op_id === OP ? { result: { job_id: "real-job" } } : { status: "rejected", code: "no_stock", error: "Not enough Battery in stock (2 left)." }))).syncOnce();
    const refused = await op(OP2);
    expect(refused).toMatchObject({ status: "rejected", code: "no_stock", error: "Not enough Battery in stock (2 left).", label: { key: "repairs.sync.part_add", params: { part: "Battery", qty: 5 } } });
    expect((await item("real-job"))!.parts).toHaveLength(0);
    expect((await list()).rows.find((r) => r.id === "real-job")!.parts).toHaveLength(0);
    expect((await db.snapshots.get("repairs.item.real-job"))!.staleAt).toBeTruthy();
  });

  it("a refused collect puts the ticket back as it was", async () => {
    const real: RepairDetailWire = { ...(await createOffline(OP)).seed, id: "job-9", ticketNumber: 9, ticketRef: null, payments: [], paidAmount: 0, status: "READY" };
    await putSnapshot(db, repairItemKey("job-9"), real, { minRole: REPAIRS_MIN_ROLE });
    const r = await send(collectCall(real, collectPlan(real, 1000), "CASH", undefined, OP2, ctx));
    expect(r.status).toBe("queued");
    expect((await item("job-9"))!.status).toBe("COLLECTED");
    await new SyncEngine(db, transport((o) => (o.op_id === OP2 ? { status: "rejected", code: "closed", error: "This device has already been collected." } : { status: "retry" }))).syncOnce();
    expect((await item("job-9"))!.status).toBe("READY");
    expect(await op(OP2)).toMatchObject({ status: "rejected", code: "closed", label: { key: "repairs.sync.collect" } });
  });
});

describe("taking back what has not been sent", () => {
  beforeEach(async () => {
    await putSnapshot(db, REPAIRS_LIST_KEY, baseList, { minRole: REPAIRS_MIN_ROLE });
  });

  it("a part added offline is removed by cancelling its own waiting operation: the pages stop showing it", async () => {
    const real: RepairDetailWire = { ...(await createOffline(OP)).seed, id: "job-9", ticketNumber: 9, ticketRef: null };
    await putSnapshot(db, repairItemKey("job-9"), real, { minRole: REPAIRS_MIN_ROLE });
    await send(addPartCall(real, { source: "manual", description: "Glue", quantity: 1, unitCost: 50, unitPrice: 100 }, OP2, ctx));
    expect((await item("job-9"))!.parts.map((p) => p.id)).toEqual([tmpiId(OP2)]);
    expect(await pendingRepairOpIds(db)).toContain(OP2);
    expect(await cancelPendingCall(db, OP2)).toBe("cancelled");
    expect((await item("job-9"))!.parts).toEqual([]);
    expect(await db.outbox.get(OP2)).toBeUndefined();
    expect(await db.meta.get(fxKey(OP2))).toBeUndefined();
    // already gone / already sent: nothing to cancel
    expect(await cancelPendingCall(db, OP2)).toBe("not_waiting");
    await db.outbox.update(OP, { status: "applied" });
    expect(await cancelPendingCall(db, OP)).toBe("not_waiting");
  });

  it("an operation another waiting one depends on cannot be cancelled alone", async () => {
    const c = await createOffline(OP);
    await send(statusCall((await item(c.tempId))!, "READY", undefined, OP2, ctx));
    expect(await cancelPendingCall(db, OP)).toBe("has_dependents");
    expect((await dependentsOf(db, OP)).map((o) => o.opId)).toEqual([OP2]);
    expect(await db.outbox.get(OP)).toBeTruthy();
  });

  it("a ticket made offline can be deleted before it was sent: its create and its notes / status / parts all go, nothing is ever sent", async () => {
    const c = await createOffline(OP);
    const seed = (await item(c.tempId))!;
    await send(statusCall(seed, "READY", undefined, OP2, ctx));
    await send(addPartCall(seed, { source: "manual", description: "Glue", quantity: 1, unitCost: 50, unitPrice: 100 }, OP3, ctx));
    expect(await cancelOfflineTicket(db, c.tempId)).toBe("cancelled");
    expect(await db.outbox.count()).toBe(0);
    expect(await db.snapshots.get(repairItemKey(c.tempId))).toBeUndefined();
    expect((await list()).rows).toEqual([]);
    expect(await db.meta.get(fxKey(OP))).toBeUndefined();
  });

  it("but not when money or another record waits behind it (a payment, a purchase fitted to it)", async () => {
    const c = await createOffline(OP);
    await send(depositCall((await item(c.tempId))!, 200, "CASH", OP2, ctx));
    expect(await cancelOfflineTicket(db, c.tempId)).toBe("has_dependents");
    expect(await db.outbox.count()).toBe(2);

    const d = await createOffline(OP3, { customerName: "Omar", customerPhone: "0777123456" });
    await send(createPurchaseCall({ supplierId: "sup-1", amountPaid: 0, items: [{ description: "Screen", quantity: 1, unitCost: 100, repairJobId: d.tempId }] }, { supplier: { id: "sup-1", name: "S", balance: 0 }, jobs: {} }, OP4, ctx));
    expect(await cancelOfflineTicket(db, d.tempId)).toBe("has_dependents");
    expect((await db.outbox.get(OP3))?.status).toBe("pending");
  });

  it("a ticket that was already sent cannot be cancelled this way", async () => {
    const c = await createOffline(OP);
    await db.outbox.update(OP, { status: "applied" });
    expect(await cancelOfflineTicket(db, c.tempId)).toBe("not_waiting");
  });
});

describe("what the queue knows", () => {
  it("lists new stores that waiting purchases create, and customers made on this till and not yet sent", async () => {
    await send(createPurchaseCall({ newStoreName: "Phone Land", amountPaid: 0, items: [{ description: "Screen", quantity: 1, unitCost: 100 }] }, { supplier: null, jobs: {} }, OP, ctx));
    await send(createPurchaseCall({ supplierId: "sup-1", amountPaid: 0, items: [{ description: "Glue", quantity: 1, unitCost: 10 }] }, { supplier: null, jobs: {} }, OP2, ctx));
    expect(await pendingNewStores(db)).toEqual([{ opId: OP, name: "Phone Land" }]);
    await db.outbox.put({ opId: "c1", seq: 99, kind: "customer.create", payload: { customer_id: "cus-new", name: "N" }, occurredAt: "x", status: "pending", attempts: 0, error: null, code: null, result: null, syncedAt: null, staffId: null });
    await db.outbox.put({ opId: "c2", seq: 100, kind: "customer.create", payload: { customer_id: "cus-old" }, occurredAt: "x", status: "applied", attempts: 0, error: null, code: null, result: null, syncedAt: null, staffId: null });
    expect([...(await pendingCustomerIds(db))]).toEqual(["cus-new"]);
  });
});

describe("who may see the saved repairs data", () => {
  it("is owner, manager and repair staff: a cashier's till drops it", async () => {
    await putSnapshot(db, REPAIRS_LIST_KEY, baseList, { minRole: REPAIRS_MIN_ROLE });
    await putSnapshot(db, repairItemKey("x"), { id: "x" }, { minRole: REPAIRS_MIN_ROLE });
    for (const role of ["owner", "manager", "repair"]) expect(await readSnapshotView(db, REPAIRS_LIST_KEY, role), role).not.toBeNull();
    expect(await readSnapshotView(db, REPAIRS_LIST_KEY, "cashier")).toBeNull();
    expect(await scrubSnapshots(db, "cashier")).toBe(2);
    expect(await db.snapshots.count()).toBe(0);
  });
  it("an offline-made ticket's queued call keeps the same role", async () => {
    const c = await createOffline(OP);
    expect((await db.meta.get(fxKey(OP)))!.value).toMatchObject({ snap: { minRole: "admin_repair", tempIds: { [c.tempId]: "job_id" } } });
    const row = hydrateDetail((await item(c.tempId))!);
    expect(row.ticketRef).toBe(c.seed.ticketRef);
  });
});

describe("Stage 5 fix B: the queue", () => {
  beforeEach(async () => {
    await putSnapshot(db, REPAIRS_LIST_KEY, baseList, { minRole: REPAIRS_MIN_ROLE });
    await putSnapshot(db, REPAIRS_PURCHASES_KEY, { purchases: [], stores: [], openJobs: [] }, { minRole: REPAIRS_MIN_ROLE });
  });

  it("I1: a queued collect waits for EVERY earlier waiting change of its ticket, so a refused predecessor refuses it (never replayed against another bill)", async () => {
    const c = await createOffline(OP);
    const seed = (await item(c.tempId))!;
    await send(depositCall(seed, 200, "CASH", OP2, ctx));
    await send(addPartCall(seed, { source: "manual", description: "Glue", quantity: 1, unitCost: 50, unitPrice: 100 }, OP3, ctx));
    // another ticket's change must NOT be waited for
    const other: RepairDetailWire = { ...seed, id: "job-other", ticketNumber: 5, ticketRef: null };
    await putSnapshot(db, repairItemKey("job-other"), other, { minRole: REPAIRS_MIN_ROLE });
    await send(noteCall(other, "x", OP4, ctx));

    const now = (await item(c.tempId))!;
    const earlier = await earlierOpsOfTicket(db, c.tempId, now.parts.map((p) => p.id));
    expect(earlier).toEqual([OP, OP2, OP3]);

    const plan = collectPlan(now, 2000);
    const COLLECT = "aa000000-1111-4222-8333-444455556666";
    const res = await queueWithNeeds({ db, online: false, staffId: null }, toQueueInput(collectCall(now, plan, "CASH", undefined, COLLECT, ctx)), earlier);
    expect(res.status).toBe("queued");
    expect((await op(COLLECT)).needs).toEqual([...new Set([OP, OP2, OP3])]);
    expect(((await op(COLLECT)).payload as { body: { max_credit: number } }).body.max_credit).toBe(0);

    // the engine sends the needs to Blink, which answers dependency_failed when one of them was refused
    const t = transport((o) => (o.op_id === OP ? { result: { job_id: "real-job" } } : { result: { success: true } }));
    await new SyncEngine(db, t).syncOnce();
    expect(t.pushed[0].ops.find((o) => o.op_id === COLLECT)!.needs).toEqual([OP, OP2, OP3]);
  });

  it("I1: the op is never visible in the outbox without its needs (they are written with the enqueue, in one step)", async () => {
    const c = await createOffline(OP);
    const seen: Array<string[] | undefined> = [];
    db.outbox.hook("creating", (_pk, obj) => {
      if (obj.opId === OP2) seen.push(obj.needs);
    });
    let updates = 0;
    db.outbox.hook("updating", () => {
      updates++;
    });
    const order: string[] = [];
    await queueWithNeeds({ db, online: false, staffId: null, syncNow: () => order.push("sync") }, toQueueInput(noteCall((await item(c.tempId))!, "hi", OP2, ctx)), [OP]);
    expect(seen).toEqual([[OP]]);
    expect(updates).toBe(0); // no second step that adds them afterwards
    expect(order).toEqual(["sync"]);
  });

  it("seeds: cancelling a waiting create and dismissing a refused one both delete the seeded repairs.item.tmp_* snapshot", async () => {
    const c = await createOffline(OP);
    expect(await db.snapshots.get(repairItemKey(c.tempId))).toBeTruthy();
    expect(await cancelPendingCall(db, OP)).toBe("cancelled"); // the foundation deletes what the call seeded
    expect(await db.snapshots.get(repairItemKey(c.tempId))).toBeUndefined();

    const d = await createOffline(OP2);
    await new SyncEngine(db, transport(() => ({ status: "rejected", code: "customer_not_found", error: "Customer not found." }))).syncOnce();
    expect(await db.snapshots.get(repairItemKey(d.tempId))).toBeTruthy(); // refused, not dismissed: it stays so the page can say "refused"
    expect(await dismissApiCall(db, OP2)).toBe(true);
    expect(await db.snapshots.get(repairItemKey(d.tempId))).toBeUndefined();
  });

  it("cancel outcomes each get their own plain sentence (sending / linked / just sent), present in en, fr and ar", async () => {
    const c = await createOffline(OP);
    await send(noteCall((await item(c.tempId))!, "x", OP2, ctx));
    expect(await cancelPendingCall(db, OP)).toBe("has_dependents");
    await markSending(db, [await op(OP2)]);
    expect(await cancelPendingCall(db, OP2)).toBe("sending");
    expect(await cancelPendingCall(db, "gone")).toBe("not_waiting");
    const keys = new Set(["sending", "has_dependents", "not_waiting"].map((o) => cancelFailKey(o as "sending", "repairs.offline.err.partLinked")));
    expect(keys.size).toBe(3);
    for (const area of [enRepairs, frRepairs, arRepairs] as Record<string, string>[]) for (const k of keys) expect(area[k], k).toBeTruthy();
  });

  it("I4: a ticket whose creation was refused is known as refused, with its reason and the changes that depended on it", async () => {
    const c = await createOffline(OP);
    await send(statusCall((await item(c.tempId))!, "READY", undefined, OP2, ctx));
    expect(await refusedCreateOf(db, c.tempId)).toBeNull();
    await new SyncEngine(db, transport((o) => (o.op_id === OP ? { status: "rejected", code: "customer_not_found", error: "Customer not found." } : { status: "rejected", code: "dependency_failed", error: "needs" }))).syncOnce();
    const refused = await refusedCreateOf(db, c.tempId);
    expect(refused).toMatchObject({ opId: OP, status: "rejected", code: "customer_not_found" });
    expect((await refusedOpsOfTicket(db, c.tempId)).map((o) => o.opId).sort()).toEqual([OP, OP2].sort());
    expect(await refusedCreateOf(db, "real-id")).toBeNull();
  });

  it("I5: after a status change is applied only the ticket, the list and the stats are marked stale (not every repairs key)", async () => {
    const real: RepairDetailWire = { ...(await createOffline(OP)).seed, id: "job-9", ticketNumber: 9, ticketRef: null };
    await db.outbox.delete(OP);
    await db.meta.delete(fxKey(OP));
    await putSnapshot(db, repairItemKey("job-9"), real, { minRole: REPAIRS_MIN_ROLE });
    await putSnapshot(db, repairItemKey("job-8"), { ...real, id: "job-8" }, { minRole: REPAIRS_MIN_ROLE });
    await putSnapshot(db, "repairs.stats.range=today", { x: 1 }, { minRole: REPAIRS_MIN_ROLE });
    await send(statusCall(real, "DIAGNOSING", undefined, OP2, ctx));
    await new SyncEngine(db, transport(() => ({ result: { success: true } }))).syncOnce();
    expect((await db.snapshots.get(repairItemKey("job-9")))!.staleAt).toBeTruthy();
    expect((await db.snapshots.get(REPAIRS_LIST_KEY))!.staleAt).toBeTruthy();
    expect((await db.snapshots.get(repairItemKey("job-8")))!.staleAt).toBeFalsy();
    expect((await db.snapshots.get(REPAIRS_PURCHASES_KEY))!.staleAt).toBeFalsy();
    expect((await db.snapshots.get("repairs.stats.range=today"))!.staleAt).toBeFalsy();
  });

  it("M12: tickets with waiting changes are found, so the list can recompute their rows from the ticket's own saved copy", async () => {
    const c = await createOffline(OP);
    await send(addPartCall((await item(c.tempId))!, { source: "manual", description: "Glue", quantity: 1, unitCost: 50, unitPrice: 100 }, OP2, ctx));
    expect(await ticketsWithWaitingChanges(db)).toEqual([c.tempId]);
    await cancelPendingCall(db, OP2);
    expect(await ticketsWithWaitingChanges(db)).toEqual([]); // the part is gone; the create's own row patch is complete on its own
  });

  it("M14: a ticket for a customer made on this till waits for that customer's creation", async () => {
    await db.outbox.put({ opId: "cust-op", seq: 1, kind: "customer.create", payload: { customer_id: "cus-new", name: "N", phone: "0555123456" }, occurredAt: "x", status: "pending", attempts: 0, error: null, code: null, result: null, syncedAt: null, staffId: null });
    expect(await customerCreateOpOf(db, "cus-new")).toBe("cust-op");
    expect(await customerCreateOpOf(db, "cus-other")).toBeNull();
    const c = await createOffline(OP, { customerName: "N", customerPhone: "0555123456" });
    expect(c.tempId).toBe(`tmp_${OP}`);
    const res = await queueWithNeeds({ db, online: false, staffId: null }, toQueueInput(noteCall((await item(c.tempId))!, "hi", OP2, ctx)), ["cust-op", "not-waiting"]);
    expect(res.status).toBe("queued");
    expect((await op(OP2)).needs).toEqual([OP, "cust-op"]); // the one the payload names + the extra waiting one (any kind); "not-waiting" is ignored
  });
});
