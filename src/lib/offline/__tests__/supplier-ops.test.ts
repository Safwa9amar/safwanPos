import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { EVERYTHING, reapplyPending, undoRefused, undoReviewed } from "@/lib/offline/effects";
import { applyResultsDetailed, pendingOps } from "@/lib/offline/outbox";
import { createPurchaseOrderLocal, receivePurchaseOrderLocal } from "@/lib/offline/purchase-ops";
import { addSupplierPaymentLocal, createSupplierLocal, deleteSupplierLocal, updateSupplierLocal, updateSupplierPaymentLocal } from "@/lib/offline/supplier-ops";
import type { SupplierForm } from "@/lib/offline/supplier-types";

let n = 0;
let db: PosLocalDb;
const who = { staffId: null };
const at = () => new Date("2026-12-06T10:00:00.000Z");
const form = (over: Partial<SupplierForm> = {}): SupplierForm => ({ name: "Acme", phone: "0550", status: "ACTIVE", ...over });
const SID = "11111111-1111-4111-8111-111111111111";
const PID = "22222222-2222-4222-8222-222222222222";

beforeEach(async () => {
  db = new PosLocalDb(`supplier-ops-${++n}`);
  await db.suppliers.put({ id: SID, name: "Acme", phone: "0550", status: "active", balance: 100, created_at: "x", updated_at: "x" } as never);
  await db.products.put({ id: PID, title: "Milk", image: "", category: "", barcodes: ["1"], price: 110, stock: 8, min_stock: 0, sale_unit: "each", updated_at: "u" });
});

const settle = async (status: "rejected" | "review" | "applied", result?: unknown) => {
  const ops = await pendingOps(db);
  return applyResultsDetailed(db, ops.map((o) => ({ op_id: o.opId, status, duplicate: false, code: "x", error: "x", result })));
};

describe("suppliers", () => {
  it("a created supplier shows at once, is queued, and a refusal removes it", async () => {
    const r = await createSupplierLocal(db, form({ name: "Beta" }), who, at);
    expect(r.success).toBe(true);
    expect(await db.suppliers.count()).toBe(2);
    const { rejected } = await settle("rejected");
    await undoRefused(db, rejected);
    expect(await db.suppliers.count()).toBe(1);
  });
  it("an edit sends the changed fields with their base; two chained edits refused give back the original", async () => {
    await updateSupplierLocal(db, SID, form({ name: "Acme 2" }), who, at);
    await updateSupplierLocal(db, SID, form({ name: "Acme 3" }), who, at);
    const [first] = await pendingOps(db);
    expect(first.payload).toMatchObject({ base: { name: "Acme" }, changes: { name: "Acme 2" } });
    const { rejected } = await settle("rejected");
    await undoRefused(db, rejected);
    expect((await db.suppliers.get(SID))?.name).toBe("Acme");
  });
  it("is not deletable while it has orders", async () => {
    await db.purchase_orders.put({ id: "o1", supplier_id: SID, items: [] } as never);
    expect(await deleteSupplierLocal(db, SID, who, at)).toEqual({ success: false, code: "supplier_in_use" });
  });
  it("a payment lowers the balance, survives a pull that overwrote the supplier, and is undone when refused", async () => {
    await addSupplierPaymentLocal(db, SID, 30, null, who, at);
    expect((await db.suppliers.get(SID))?.balance).toBe(70);
    await db.suppliers.update(SID, { balance: 100 }); // the server's value
    await reapplyPending(db, { products: new Set(), customers: new Set(), suppliers: new Set([SID]) });
    expect((await db.suppliers.get(SID))?.balance).toBe(70);
    const { rejected } = await settle("rejected");
    await undoRefused(db, rejected);
    expect((await db.suppliers.get(SID))?.balance).toBe(100);
    expect(await db.supplier_payments.count()).toBe(0);
  });
  it("a payment edit the server held whole is undone", async () => {
    await db.supplier_payments.put({ id: "pay1", supplier_id: SID, amount: 30, payment_date: "d", notes: null });
    await updateSupplierPaymentLocal(db, "pay1", 50, "x", who, at);
    expect((await db.supplier_payments.get("pay1"))?.amount).toBe(50);
    const { reviewed } = await settle("review");
    await undoReviewed(db, reviewed);
    expect((await db.supplier_payments.get("pay1"))?.amount).toBe(30);
    expect((await db.suppliers.get(SID))?.balance).toBe(100);
  });
  it("a payment edit that WAS applied but flagged an overpayment keeps its local effect", async () => {
    await db.supplier_payments.put({ id: "pay1", supplier_id: SID, amount: 30, payment_date: "d", notes: null });
    await updateSupplierPaymentLocal(db, "pay1", 50, "x", who, at);
    const { reviewed } = await settle("review", { payment_id: "pay1", balance: -5 });
    await undoReviewed(db, reviewed);
    expect((await db.supplier_payments.get("pay1"))?.amount).toBe(50);
  });
});

describe("purchases", () => {
  const input = { supplierId: SID, receiveNow: true, payment: { mode: "partial" as const, amount: 40 }, items: [{ productId: PID, quantity: 2, costPrice: 50 }] };
  it("received now: stock, balance and the payment row (under the id sent) appear at once, and a full re-download keeps them while waiting", async () => {
    await createPurchaseOrderLocal(db, input, who, at);
    const [op] = await pendingOps(db);
    const pid = (op.payload as { payment_id: string }).payment_id;
    expect((await db.products.get(PID))?.stock).toBe(10);
    expect((await db.suppliers.get(SID))?.balance).toBe(160); // +100 ordered, -40 paid
    expect((await db.supplier_payments.get(pid))?.amount).toBe(40);
    await db.products.update(PID, { stock: 8 });
    await db.suppliers.update(SID, { balance: 100 });
    await db.supplier_payments.clear();
    await db.purchase_orders.clear();
    await reapplyPending(db, EVERYTHING);
    expect((await db.products.get(PID))?.stock).toBe(10);
    expect((await db.suppliers.get(SID))?.balance).toBe(160);
    expect(await db.supplier_payments.get(pid)).toBeTruthy();
  });
  it("a refused received-now order takes everything back", async () => {
    await createPurchaseOrderLocal(db, input, who, at);
    const { rejected } = await settle("rejected");
    await undoRefused(db, rejected);
    expect((await db.products.get(PID))?.stock).toBe(8);
    expect((await db.suppliers.get(SID))?.balance).toBe(100);
    expect(await db.supplier_payments.count()).toBe(0);
    expect(await db.purchase_orders.count()).toBe(0);
  });
  it("a delivery against a waiting order moves stock and balance, and a refusal reverses both", async () => {
    await createPurchaseOrderLocal(db, { supplierId: SID, receiveNow: false, items: [{ productId: PID, quantity: 4, costPrice: 10 }] }, who, at);
    const po = (await db.purchase_orders.toArray())[0];
    const res = await receivePurchaseOrderLocal(db, po.id, [{ itemId: po.items[0].id, receivedNow: 3 }], who, at);
    expect(res.success).toBe(true);
    expect((await db.products.get(PID))?.stock).toBe(11);
    expect((await db.suppliers.get(SID))?.balance).toBe(130);
    const ops = await pendingOps(db);
    const { rejected } = await applyResultsDetailed(db, [{ op_id: ops[1].opId, status: "rejected", duplicate: false, code: "over_receive", error: "x" }]);
    await undoRefused(db, rejected);
    expect((await db.products.get(PID))?.stock).toBe(8);
    expect((await db.suppliers.get(SID))?.balance).toBe(100);
    expect((await db.purchase_orders.get(po.id))?.items[0].received_quantity).toBe(0);
  });
});
