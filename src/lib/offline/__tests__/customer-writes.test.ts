import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { addPayment, deleteCustomer, markCustomerReminded, upsertCustomer, voidPayment, writeOffDebt } from "@/lib/offline/customer-writes";
import { PosLocalDb } from "@/lib/offline/db";
import { EVERYTHING, reapplyPending, undoRefused, undoReviewed } from "@/lib/offline/effects";
import { setMeta } from "@/lib/offline/db";
import { isOfflineBlocked } from "@/lib/offline/offline-blocked";
import { applyResultsDetailed, pendingOps } from "@/lib/offline/outbox";
import type { WriteCtx } from "@/lib/offline/write-ctx";

let n = 0;
let db: PosLocalDb;
const at = new Date("2026-12-06T10:00:00.000Z");
const ctx = (over: Partial<WriteCtx> = {}): WriteCtx => ({ db, staffId: null, userName: "hamza", role: "owner", t: (k) => k, now: () => at, ...over });

beforeEach(async () => {
  db = new PosLocalDb(`customer-writes-${++n}`);
  await db.customers.put({
    id: "c1", name: "Karim", phone: "0550123456", email: "k@x.dz", address: null, balance: 100, credit_limit: null,
    last_reminded_at: null, blink_user_id: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z",
  });
});

describe("customer create / edit", () => {
  it("creates a customer under its own id and queues it with who made it", async () => {
    const res = await upsertCustomer(ctx({ staffId: "staff-a" }), { name: " Amine ", phone: "0661000000", email: "", address: "", creditLimit: "500" });
    expect(res).toMatchObject({ success: true });
    const row = (await db.customers.toArray()).find((c) => c.name === "Amine")!;
    expect(row).toMatchObject({ phone: "0661000000", email: null, credit_limit: 500, balance: 0 });
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "customer.create", staffId: "staff-a" });
    expect(op.payload).toEqual({ customer_id: row.id, name: "Amine", phone: "0661000000", email: null, address: null, nif: null, nis: null, rc: null, ai: null, credit_limit: 500 });
  });
  it("keeps legal ids typed on the form and leaves them alone when a caller does not speak about them", async () => {
    await upsertCustomer(ctx(), { id: "c1", name: "Karim", phone: "0550123456", email: "k@x.dz", address: "", nif: "123", rc: "R9", creditLimit: "" });
    expect((await pendingOps(db))[0].payload).toMatchObject({ changes: { nif: "123", rc: "R9" } });
    await upsertCustomer(ctx(), { id: "c1", name: "Karim", phone: "0550123456", email: "k@x.dz", address: "", creditLimit: "" });
    expect((await db.customers.get("c1"))).toMatchObject({ nif: "123", rc: "R9" });
  });
  it("refuses an email another customer already has, and queues nothing", async () => {
    expect(await upsertCustomer(ctx(), { name: "Other", email: "k@x.dz" })).toEqual({ errors: { email: ["sync.money.err.email_taken"] } });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("an edit sends only what changed, with what the till saw", async () => {
    await upsertCustomer(ctx(), { id: "c1", name: "Karim B", phone: "0550123456", email: "k@x.dz", address: "", creditLimit: "250" });
    const [op] = await pendingOps(db);
    expect(op.kind).toBe("customer.update");
    expect(op.payload).toEqual({ customer_id: "c1", changes: { name: "Karim B", credit_limit: 250 }, base: { name: "Karim", credit_limit: null } });
    expect(await db.customers.get("c1")).toMatchObject({ name: "Karim B", credit_limit: 250 });
  });
  it("an edit that changes nothing queues nothing", async () => {
    await upsertCustomer(ctx(), { id: "c1", name: "Karim", phone: "0550123456", email: "k@x.dz", address: "" });
    expect(await pendingOps(db)).toEqual([]);
  });
});

describe("payments", () => {
  it("lowers the balance at once and is queued under its own id", async () => {
    expect(await addPayment(ctx({ staffId: "staff-a", userName: "Amine" }), { customerId: "c1", amount: "60", notes: " cash " })).toEqual({ success: true });
    expect((await db.customers.get("c1"))?.balance).toBe(40);
    const p = (await db.customerPayments.toArray())[0];
    expect(p).toMatchObject({ customer_id: "c1", amount: 60, kind: "payment", notes: "cash", recorded_by: "Amine", payment_date: at.toISOString() });
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "customer.payment", staffId: "staff-a" });
    expect(op.payload).toEqual({ payment_id: p.id, customer_id: "c1", amount: 60, notes: "cash" });
  });
  it("accepts paying more than is owed (the server flags it)", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "150" });
    expect((await db.customers.get("c1"))?.balance).toBe(-50);
  });
});

describe("write-off", () => {
  it("is refused for a cashier", async () => {
    expect(await writeOffDebt(ctx({ role: "cashier" }), { customerId: "c1", amount: 10, reason: "lost" })).toEqual({ error: "sync.money.err.role_denied" });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("is refused above what the customer owes", async () => {
    const res = await writeOffDebt(ctx(), { customerId: "c1", amount: 150, reason: "lost" });
    expect(res).toEqual({ error: "sync.money.err.amount_exceeds_balance" });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("lowers the balance and is queued with its reason", async () => {
    expect(await writeOffDebt(ctx({ role: "manager" }), { customerId: "c1", amount: 40, reason: " lost " })).toEqual({ success: true });
    expect((await db.customers.get("c1"))?.balance).toBe(60);
    const p = (await db.customerPayments.toArray())[0];
    expect(p).toMatchObject({ kind: "write_off", amount: 40, notes: "lost" });
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "customer.writeoff", payload: { payment_id: p.id, customer_id: "c1", amount: 40, reason: "lost" } });
  });
});

describe("void", () => {
  it("gives the amount back, strikes the entry, and is queued", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "60" });
    const p = (await db.customerPayments.toArray())[0];
    expect(await voidPayment(ctx(), { paymentId: p.id, reason: " typo " })).toEqual({ success: true });
    expect((await db.customers.get("c1"))?.balance).toBe(100);
    expect(await db.customerPayments.get(p.id)).toMatchObject({ voided_at: at.toISOString(), void_reason: "typo", voided_by: "hamza" });
    const ops = await pendingOps(db);
    expect(ops[1]).toMatchObject({ kind: "customer.payment.void", payload: { payment_id: p.id, reason: "typo" } });
  });
  it("cannot be done twice, or by a cashier", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "60" });
    const p = (await db.customerPayments.toArray())[0];
    expect(await voidPayment(ctx({ role: "cashier" }), { paymentId: p.id, reason: "typo" })).toEqual({ error: "sync.money.err.role_denied" });
    await voidPayment(ctx(), { paymentId: p.id, reason: "typo" });
    expect(await voidPayment(ctx(), { paymentId: p.id, reason: "typo" })).toEqual({ error: "sync.money.err.already_voided" });
  });
});

describe("delete", () => {
  it("is refused while the customer owes money or has sales", async () => {
    expect(await deleteCustomer(ctx(), "c1")).toEqual({ error: "sync.money.err.has_balance" });
    await db.customers.update("c1", { balance: 0 });
    await db.customerSales.put({ id: "s1", customer_id: "c1", receipt_no: "1-000001", sale_date: "2026-11-01T00:00:00.000Z", payment_type: "cash", total_amount: 5, discount: 0, amount_paid: 5, due_date: null, cancelled_at: null, updated_at: "u", items: [] });
    expect(await deleteCustomer(ctx(), "c1")).toEqual({ error: "sync.money.err.has_history" });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("removes the customer and their payments, and queues the delete with what the till saw", async () => {
    await db.customers.update("c1", { balance: 0 });
    await db.customerPayments.put({ id: "p1", customer_id: "c1", amount: 5, payment_date: "2026-11-01T00:00:00.000Z", notes: null, kind: "payment", voided_at: null, void_reason: null, recorded_by: null, voided_by: null, updated_at: "u" });
    expect(await deleteCustomer(ctx(), "c1")).toEqual({ success: true });
    expect(await db.customers.get("c1")).toBeUndefined();
    expect(await db.customerPayments.count()).toBe(0);
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "customer.delete", payload: { customer_id: "c1", base: { name: "Karim", phone: "0550123456", email: "k@x.dz", address: null, credit_limit: null } } });
  });
});

describe("reminder mark", () => {
  it("is queued and shown at once", async () => {
    expect(await markCustomerReminded(ctx(), "c1")).toEqual({ success: true });
    expect((await db.customers.get("c1"))?.last_reminded_at).toBe(at.toISOString());
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "customer.remind", payload: { customer_id: "c1" } });
  });
});

describe("effects: pending payments survive a pull, refused ones are undone", () => {
  it("a waiting payment is put back on a customer a pull just overwrote", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "60" });
    await db.customers.update("c1", { balance: 100 }); // the server's value, without the payment
    await reapplyPending(db, { products: new Set(), customers: new Set(["c1"]) });
    expect((await db.customers.get("c1"))?.balance).toBe(40);
    await reapplyPending(db, { products: new Set(), customers: new Set(["other"]) });
    expect((await db.customers.get("c1"))?.balance).toBe(40); // not touched: unchanged
  });
  it("a full re-download keeps a payment and a customer that are still waiting", async () => {
    await upsertCustomer(ctx(), { name: "Amine" });
    const created = (await db.customers.toArray()).find((c) => c.name === "Amine")!;
    await addPayment(ctx(), { customerId: created.id, amount: "5" });
    await db.customers.clear();
    await db.customerPayments.clear();
    await reapplyPending(db, EVERYTHING);
    expect(await db.customers.get(created.id)).toBeTruthy();
    expect(await db.customerPayments.count()).toBe(1);
    expect((await db.customers.get(created.id))?.balance).toBe(-5);
  });
  it("a refused payment is taken off again", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "60" });
    const [op] = await pendingOps(db);
    const { rejected } = await applyResultsDetailed(db, [{ op_id: op.opId, status: "rejected", duplicate: false, code: "customer_not_found", error: "gone" }]);
    await undoRefused(db, rejected);
    expect((await db.customers.get("c1"))?.balance).toBe(100);
    expect(await db.customerPayments.count()).toBe(0);
  });
  it("a refused edit puts the old values back; a refused create removes the customer", async () => {
    await upsertCustomer(ctx(), { id: "c1", name: "Karim B", phone: "0550123456", email: "k@x.dz", address: "" });
    await upsertCustomer(ctx(), { name: "Amine" });
    const ops = await pendingOps(db);
    const { rejected } = await applyResultsDetailed(db, ops.map((o) => ({ op_id: o.opId, status: "rejected" as const, duplicate: false, code: "x", error: "x" })));
    await undoRefused(db, rejected);
    expect((await db.customers.get("c1"))?.name).toBe("Karim");
    expect((await db.customers.toArray()).map((c) => c.name)).toEqual(["Karim"]);
  });
  it("a refused void gives the payment back its strike-through-free state and the balance its amount", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "60" });
    const p = (await db.customerPayments.toArray())[0];
    await voidPayment(ctx(), { paymentId: p.id, reason: "typo" });
    const voidOp = (await pendingOps(db))[1];
    const { rejected } = await applyResultsDetailed(db, [{ op_id: voidOp.opId, status: "rejected", duplicate: false, code: "x", error: "x" }]);
    await undoRefused(db, rejected);
    expect((await db.customerPayments.get(p.id))?.voided_at).toBeNull();
    expect((await db.customers.get("c1"))?.balance).toBe(40);
  });
  it("a delete the server skipped puts the customer back", async () => {
    await db.customers.update("c1", { balance: 0 });
    await deleteCustomer(ctx(), "c1");
    const [op] = await pendingOps(db);
    const { reviewed } = await applyResultsDetailed(db, [{ op_id: op.opId, status: "review", duplicate: false, result: { deleted: false, reason: "has_balance" } }]);
    await undoReviewed(db, reviewed);
    expect(await db.customers.get("c1")).toBeTruthy();
  });
});

describe("offline past the block limit", () => {
  it("a customer write is refused as a blocked error and saves nothing (no customer, no queued op)", async () => {
    await setMeta(db, "lastSyncAt", "2026-11-01T00:00:00.000Z");
    const late = () => new Date("2026-12-06T10:00:00.000Z");
    const before = await db.customers.count();
    const err = await upsertCustomer(ctx({ now: late }), { name: "Late", phone: "0661000001", email: "", address: "", creditLimit: "" }).catch((e) => e);
    expect(isOfflineBlocked(err)).toBe(true);
    expect(await db.customers.count()).toBe(before);
    expect(await pendingOps(db)).toEqual([]);
    const pay = await addPayment(ctx({ now: late }), { customerId: "c1", amount: "10", notes: "" }).catch((e) => e);
    expect(isOfflineBlocked(pay)).toBe(true);
    expect((await db.customers.get("c1"))?.balance).toBe(100);
  });
});

describe("review fixes: ghost write-off, chains", () => {
  it("a write-off the server found nothing to forgive is removed and its amount goes back on the customer", async () => {
    await writeOffDebt(ctx(), { customerId: "c1", amount: 30, reason: "gift" });
    expect((await db.customers.get("c1"))?.balance).toBe(70);
    const [op] = await pendingOps(db);
    const { reviewed } = await applyResultsDetailed(db, [{ op_id: op.opId, status: "review", duplicate: false, result: { payment_id: null, customer_id: "c1", balance: 100, applied: 0 } }]);
    await undoReviewed(db, reviewed);
    expect((await db.customers.get("c1"))?.balance).toBe(100);
    expect(await db.customerPayments.count()).toBe(0);
  });
  it("a write-off the server applied (a payment id came back) stays", async () => {
    await writeOffDebt(ctx(), { customerId: "c1", amount: 30, reason: "gift" });
    const [op] = await pendingOps(db);
    const { reviewed } = await applyResultsDetailed(db, [{ op_id: op.opId, status: "review", duplicate: false, result: { payment_id: "x", customer_id: "c1", balance: 70, applied: 30 } }]);
    await undoReviewed(db, reviewed);
    expect((await db.customers.get("c1"))?.balance).toBe(70);
    expect(await db.customerPayments.count()).toBe(1);
  });
  it("a payment and its void both refused leave the customer as before, in any order the server lists them", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "60" });
    const p = (await db.customerPayments.toArray())[0];
    await voidPayment(ctx(), { paymentId: p.id, reason: "typo" });
    const ops = await pendingOps(db);
    const { rejected } = await applyResultsDetailed(db, ops.map((o) => ({ op_id: o.opId, status: "rejected" as const, duplicate: false, code: "x", error: "x" })));
    await undoRefused(db, rejected);
    expect((await db.customers.get("c1"))?.balance).toBe(100);
    expect(await db.customerPayments.count()).toBe(0);
  });
  it("two chained edits of one field, both refused, give back the ORIGINAL value", async () => {
    await upsertCustomer(ctx(), { id: "c1", name: "Karim B", phone: "0550123456", email: "k@x.dz", address: "" });
    await upsertCustomer(ctx(), { id: "c1", name: "Karim C", phone: "0550123456", email: "k@x.dz", address: "" });
    const ops = await pendingOps(db);
    const { rejected } = await applyResultsDetailed(db, ops.map((o) => ({ op_id: o.opId, status: "rejected" as const, duplicate: false, code: "x", error: "x" })));
    await undoRefused(db, rejected);
    expect((await db.customers.get("c1"))?.name).toBe("Karim");
  });
});

describe("indexed lookups", () => {
  it("finds an email clash and a customer's sales through indexes", async () => {
    expect(await upsertCustomer(ctx(), { name: "Other", email: "k@x.dz" })).toMatchObject({ errors: { email: expect.any(Array) } });
    expect(await upsertCustomer(ctx(), { id: "c1", name: "Karim", email: "k@x.dz" })).toMatchObject({ success: true });
    await db.sales.put({ id: "s1", customerId: "c1", saleDate: new Date() } as never);
    await db.customers.update("c1", { balance: 0 });
    expect(await deleteCustomer(ctx(), "c1")).toHaveProperty("error");
  });
});

describe("snapshots of settled operations", () => {
  it("the saved effect of an operation that ended in review is cleaned up once undoReviewed ran", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "60" });
    const [op] = await pendingOps(db);
    expect(await db.meta.get(`fx:${op.opId}`)).toBeTruthy();
    const { reviewed } = await applyResultsDetailed(db, [{ op_id: op.opId, status: "review", duplicate: false, result: { payment_id: op.opId, customer_id: "c1", balance: -10 } }]);
    await undoReviewed(db, reviewed);
    expect(await db.meta.get(`fx:${op.opId}`)).toBeUndefined();
    expect((await db.customers.get("c1"))?.balance).toBe(40); // the payment itself stands
  });
});
