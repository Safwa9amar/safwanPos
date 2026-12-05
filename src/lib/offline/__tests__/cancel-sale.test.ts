import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { cancelSaleLocal } from "@/lib/offline/cancel-sale";
import { PosLocalDb, setMeta } from "@/lib/offline/db";
import { pendingOps } from "@/lib/offline/outbox";
import { recordSale } from "@/lib/offline/record-sale";

let n = 0;
let db: PosLocalDb;
let saleId: string;
beforeEach(async () => {
  db = new PosLocalDb(`cancel-${++n}`);
  await setMeta(db, "device", { id: "d", code: 2, name: "Till 2", retired: false });
  await db.products.put({ id: "p1", title: "Milk", image: "", category: "", barcodes: [], price: 110, stock: 8, min_stock: 0, sale_unit: "each", updated_at: "u" });
  await db.customers.put({ id: "c1", name: "Karim", phone: null, balance: 100, credit_limit: null, updated_at: "u" });
  const customer = { id: "c1", name: "Karim", phone: null, balance: 100, creditLimit: null } as never;
  saleId = (await recordSale(db, { items: [{ productId: "p1", name: "Milk", price: 110, quantity: 2, stock: 8, unit: "EACH" }], paymentType: "CREDIT", customer, amountPaid: 20, cashier: { id: "staff-a", name: "Amine" } })).sale.id;
});
const by = { staffId: "mgr-1", name: "Salim", role: "manager" as const };

describe("cancelSaleLocal", () => {
  it("puts the stock and the debt back and queues the cancel after the sale", async () => {
    await cancelSaleLocal(db, { saleId, reason: "mistake", note: "wrong customer", by, now: new Date("2026-12-06T11:00:00Z") });
    expect((await db.products.get("p1"))?.stock).toBe(8);
    expect((await db.customers.get("c1"))?.balance).toBe(100);
    expect((await db.sales.get(saleId))?.cancellation).toMatchObject({ reason: "mistake", note: "wrong customer", byName: "Salim" });
    const ops = await pendingOps(db);
    expect(ops.map((o) => o.kind)).toEqual(["sale.create", "sale.cancel"]);
    expect(ops[1]).toMatchObject({ staffId: "mgr-1", payload: { sale_id: saleId, reason: "mistake", note: "wrong customer", actor_name: "Salim" } });
  });
  it("never takes a customer below zero", async () => {
    await db.customers.update("c1", { balance: 50 });
    await cancelSaleLocal(db, { saleId, reason: "mistake", by });
    expect((await db.customers.get("c1"))?.balance).toBe(0);
  });
  it("leaves a negative balance alone (reduces by min(debt, max(balance, 0)))", async () => {
    await db.customers.update("c1", { balance: -20 });
    await cancelSaleLocal(db, { saleId, reason: "mistake", by });
    expect((await db.customers.get("c1"))?.balance).toBe(-20);
    expect((await db.sales.get(saleId))?.cancellation?.balanceReduced).toBe(0);
  });
  it("never sends an empty actor name", async () => {
    await cancelSaleLocal(db, { saleId, reason: "mistake", by: { ...by, name: "  " } });
    const cancel = (await pendingOps(db)).find((o) => o.kind === "sale.cancel");
    expect((cancel?.payload as { actor_name: string }).actor_name).toBe("Owner");
  });
  it("refuses a cashier, a second cancel and a sale this till does not have", async () => {
    await expect(cancelSaleLocal(db, { saleId, reason: "mistake", by: { ...by, role: "cashier" } })).rejects.toThrow("not_allowed");
    await cancelSaleLocal(db, { saleId, reason: "mistake", by });
    await expect(cancelSaleLocal(db, { saleId, reason: "mistake", by })).rejects.toThrow("already_cancelled");
    await expect(cancelSaleLocal(db, { saleId: "nope", reason: "mistake", by })).rejects.toThrow("not_found");
    expect((await pendingOps(db)).filter((o) => o.kind === "sale.cancel")).toHaveLength(1);
  });
});
