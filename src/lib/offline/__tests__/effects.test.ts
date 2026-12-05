import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { cancelSaleLocal } from "@/lib/offline/cancel-sale";
import { PosLocalDb, setMeta } from "@/lib/offline/db";
import { reapplyPending, undoRefused, EVERYTHING } from "@/lib/offline/effects";
import { applyResultsDetailed } from "@/lib/offline/outbox";
import { recordSale } from "@/lib/offline/record-sale";

let n = 0;
let db: PosLocalDb;
let saleId: string;
const by = { staffId: "mgr-1", name: "Salim", role: "manager" as const };
beforeEach(async () => {
  db = new PosLocalDb(`effects-${++n}`);
  await setMeta(db, "device", { id: "d", code: 2, name: "Till 2", retired: false });
  await db.products.put({ id: "p1", title: "Milk", image: "", category: "", barcodes: [], price: 110, stock: 8, min_stock: 0, sale_unit: "each", updated_at: "u" });
  await db.customers.put({ id: "c1", name: "Karim", phone: null, balance: 100, credit_limit: null, updated_at: "u" });
  const customer = { id: "c1", name: "Karim", phone: null, balance: 100, creditLimit: null } as never;
  saleId = (await recordSale(db, { items: [{ productId: "p1", name: "Milk", price: 110, quantity: 2, stock: 8, unit: "EACH" }], paymentType: "CREDIT", customer, amountPaid: 20, cashier: { id: null, name: "A" } })).sale.id;
});

const refuse = async (opId: string) => {
  const { rejected } = await applyResultsDetailed(db, [{ op_id: opId, status: "rejected", duplicate: false, code: "x", error: "nope" }]);
  await undoRefused(db, rejected);
};

describe("effects of operations on the local copy", () => {
  it("a refused sale gives the stock and the debt back and keeps the reason", async () => {
    await refuse(saleId);
    expect((await db.products.get("p1"))?.stock).toBe(8);
    expect((await db.customers.get("c1"))?.balance).toBe(100);
    expect((await db.sales.get(saleId))?.refused).toEqual({ code: "x", error: "nope" });
  });

  it("a refused cancel makes the sale stand again", async () => {
    await cancelSaleLocal(db, { saleId, reason: "mistake", by });
    const cancel = (await db.outbox.filter((o) => o.kind === "sale.cancel").toArray())[0];
    await refuse(cancel.opId);
    expect((await db.products.get("p1"))?.stock).toBe(6);
    expect((await db.customers.get("c1"))?.balance).toBe(300);
    expect((await db.sales.get(saleId))?.cancellation).toBeNull();
  });

  it("a sale and its cancel both refused leave the copy as it was before the sale", async () => {
    await cancelSaleLocal(db, { saleId, reason: "mistake", by });
    const ops = await db.outbox.toArray();
    const { rejected } = await applyResultsDetailed(db, ops.map((o) => ({ op_id: o.opId, status: "rejected" as const, duplicate: false, code: "x", error: "nope" })));
    await undoRefused(db, rejected);
    expect((await db.products.get("p1"))?.stock).toBe(8);
    expect((await db.customers.get("c1"))?.balance).toBe(100);
  });

  it("re-applies only the waiting operations onto rows the server just overwrote", async () => {
    await db.products.update("p1", { stock: 8 }); // server value
    await db.customers.update("c1", { balance: 100 });
    await reapplyPending(db, { products: new Set(["p1"]), customers: new Set() });
    expect((await db.products.get("p1"))?.stock).toBe(6);
    expect((await db.customers.get("c1"))?.balance).toBe(100); // not touched by the pull
    await applyResultsDetailed(db, [{ op_id: saleId, status: "applied", duplicate: false }]);
    await db.products.update("p1", { stock: 6 });
    await reapplyPending(db, EVERYTHING);
    expect((await db.products.get("p1"))?.stock).toBe(6); // an applied operation is not re-applied
  });
});
