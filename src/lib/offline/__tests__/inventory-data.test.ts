import "fake-indexeddb/auto";

import { adjustStockLocal } from "@/lib/offline/catalog-ops";
import { PosLocalDb } from "@/lib/offline/db";
import { describe, expect, it } from "vitest";

import { buildProductStock, inventoryCategories, loadProductStock, localToInventoryProduct } from "@/lib/offline/inventory-data";
import type { LocalBatch, LocalMovement, LocalProductCost, LocalProductFull } from "@/lib/offline/stock-types";

const milk: LocalProductFull = {
  id: "p1", title: "Milk", image: "m.jpg", category: "Dairy", barcodes: ["111", "222"], price: 110, stock: -2, min_stock: 2, sale_unit: "each", updated_at: "2026-12-06T10:00:00Z",
  pos_price: 110, online_price: 120, blink_price: 120, brand: "Candia", expiry_date: "2026-12-30", review_status: "approved", created_at: "2026-01-01T00:00:00Z",
};
const cost: LocalProductCost = { id: "p1", last_cost: 80, avg_cost: 82.5, value_at_cost: 660, unknown_qty: 3, next_expiry: "2026-12-30", updated_at: "u" };

describe("inventory data", () => {
  it("shows costs and margin to the owner and managers", () => {
    const p = localToInventoryProduct(milk, cost, "store-1", true);
    expect(p).toMatchObject({ id: "p1", name: "Milk", price: 110, onlinePrice: 120, posPrice: 110, costPrice: 80, avgCost: 82.5, lastCost: 80, unknownCostQty: 3, owed: 2, categoryId: "Dairy", userId: "store-1" });
    expect(p.marginPct).toBe(25);
    expect(p.barcodes.map((b) => b.code)).toEqual(["111", "222"]);
    expect(p.nextExpiry?.toISOString().slice(0, 10)).toBe("2026-12-30");
  });
  it("shows no cost at all to anyone else, even if a cost row is somehow there", () => {
    const p = localToInventoryProduct(milk, cost, "store-1", false);
    expect([p.costPrice, p.avgCost, p.lastCost, p.marginPct, p.unknownCostQty, p.nextExpiry]).toEqual([null, null, null, null, 0, null]);
  });
  it("copes with a row pulled before the update (no stage 3 fields yet)", () => {
    const old: LocalProductFull = { id: "p2", title: "Rice", image: "", category: "", barcodes: ["9"], price: 200, stock: 1, min_stock: 0, sale_unit: "kg", updated_at: "u" };
    const p = localToInventoryProduct(old, undefined, "s", false);
    expect([p.onlinePrice, p.unit, p.reviewStatus, p.isAvailable]).toEqual([200, "KG", "approved", true]);
  });
  it("lists the stored categories with local counts, plus names only products use", () => {
    const cats = inventoryCategories([{ id: "Dairy", name: "Dairy", product_count: 99 }, { id: "Empty", name: "Empty", product_count: 0 }], [milk, { ...milk, id: "p3", category: "Bakery" }]);
    expect(cats).toEqual([
      { id: "Bakery", name: "Bakery", productCount: 1 },
      { id: "Dairy", name: "Dairy", productCount: 1 },
      { id: "Empty", name: "Empty", productCount: 0 },
    ]);
  });
});

const batch = (id: string, remaining: number, expiry: string | null, at: string): LocalBatch => ({
  id, product_id: "p1", received_qty: 5, remaining_qty: remaining, covered_qty: 0, unit_cost: 80, expiry_date: expiry, source: "adjustment", source_id: null, supplier_id: null, received_at: at, updated_at: "u",
});
const move = (id: string, reason: string, at: string): LocalMovement => ({
  id, product_id: "p1", qty_change: 1, qty_before: 0, qty_after: 1, reason, sub_reason: null, ref_type: null, ref_id: null, uncosted_qty: 0, unknown_cost_qty: 0, cost_total: 0,
  reversed_at: null, note: null, staff_id: null, staff_name: null, created_at: at, updated_at: "u",
});

describe("buildProductStock", () => {
  const product = { ...milk, stock: 8 };
  it("orders open batches expiry first, then empty ones newest first", () => {
    const s = buildProductStock({
      product, cost,
      batches: [batch("late", 2, "2027-01-01", "1"), batch("none", 2, null, "2"), batch("soon", 1, "2026-12-30", "3"), batch("e1", 0, null, "4"), batch("e2", 0, null, "5")],
      movements: [], waiting: [],
    });
    expect(s.batches.map((b) => b.id)).toEqual(["soon", "late", "none", "e2", "e1"]);
    expect([s.stock, s.owed, s.avg_cost, s.last_cost, s.value_at_cost, s.unknown_qty]).toEqual([8, 0, 82.5, 80, 660, 3]);
  });
  it("lists sent movements newest first and the filter applies to them", () => {
    const movements = [move("a", "sale", "2026-12-01"), move("b", "adjustment_in", "2026-12-03"), move("c", "adjustment_in", "2026-12-02")];
    expect(buildProductStock({ product, cost, batches: [], movements, waiting: [] }).movements.map((m) => m.id)).toEqual(["b", "c", "a"]);
    expect(buildProductStock({ product, cost, batches: [], movements, waiting: [], reason: "adjustment_in" }).movements.map((m) => m.id)).toEqual(["b", "c"]);
  });
  it("shows waiting adjustments first, flagged, with before/after worked back from the stock shown", () => {
    const waiting = [
      { opId: "w1", seq: 1, kind: "stock.adjust", payload: { product_id: "p1", direction: "out", qty: 2, sub_reason: "lost" }, occurredAt: "t1", staffId: null },
      { opId: "w2", seq: 2, kind: "stock.adjust", payload: { product_id: "p1", direction: "in", qty: 5, sub_reason: "found", note: "n" }, occurredAt: "t2", staffId: "s1" },
      { opId: "w3", seq: 3, kind: "stock.adjust", payload: { product_id: "other", direction: "in", qty: 1, sub_reason: "found" }, occurredAt: "t3", staffId: null },
    ];
    const s = buildProductStock({ product, cost, batches: [], movements: [move("a", "sale", "2026-12-01")], waiting });
    expect(s.movements.map((m) => [m.id, "waiting" in m ? m.waiting : false])).toEqual([["w2", true], ["w1", true], ["a", false]]);
    const [w2, w1] = s.movements;
    expect([w2.qty_before, w2.qty_after, w2.qty_change, w2.note, w2.staff_id]).toEqual([3, 8, 5, "n", "s1"]);
    expect([w1.qty_before, w1.qty_after, w1.qty_change]).toEqual([5, 3, -2]);
  });
  it("shows no cost to a role that holds none", () => {
    const s = buildProductStock({ product, cost: undefined, batches: [], movements: [], waiting: [] });
    expect([s.avg_cost, s.last_cost, s.value_at_cost, s.unknown_qty]).toEqual([null, null, 0, 0]);
  });
  it("reports what the till owes when stock is below zero", () => {
    expect(buildProductStock({ product: { ...milk, stock: -2 }, cost, batches: [], movements: [], waiting: [] }).owed).toBe(2);
  });
});

describe("loadProductStock", () => {
  it("lists open batches first and shows a waiting adjustment flagged", async () => {
    const db = new PosLocalDb("load-stock");
    await db.products.put({ ...milk, id: "p1", stock: 5 });
    await db.stock_batches.bulkPut([
      { id: "b1", product_id: "p1", remaining_qty: 2, received_at: "2026-12-01", expiry_date: "2026-12-30", updated_at: "u" } as never,
      { id: "b2", product_id: "p1", remaining_qty: 3, received_at: "2026-12-02", expiry_date: "2026-12-10", updated_at: "u" } as never,
    ]);
    await adjustStockLocal(db, "p1", { direction: "out", qty: 1, sub_reason: "damaged" }, { staffId: null, role: "owner" });
    const s = (await loadProductStock(db, "p1"))!;
    expect(s.batches.map((b) => b.id)).toEqual(["b2", "b1"]);
    expect(s.movements[0]).toMatchObject({ waiting: true, qty_change: -1, qty_after: 4 });
    expect(await loadProductStock(db, "nope")).toBeNull();
    db.close();
  });

  it("leaves out every cost figure when the role cannot see costs", async () => {
    const db = new PosLocalDb("load-stock-nocost");
    await db.products.put({ ...milk, id: "p1", stock: 5 });
    await db.product_costs.put({ id: "p1", last_cost: 80, avg_cost: 75, value_at_cost: 375, unknown_qty: 0, next_expiry: null, updated_at: "u" });
    await db.stock_batches.put({ id: "b1", product_id: "p1", remaining_qty: 2, unit_cost: 70, received_at: "2026-12-01", expiry_date: null, updated_at: "u" } as never);
    await db.stock_movements.put({ id: "m1", product_id: "p1", created_at: "2026-12-01", reason: "sale", cost_total: 9, uncosted_qty: 1, unknown_cost_qty: 1 } as never);
    const s = (await loadProductStock(db, "p1", undefined, false))!;
    expect([s.avg_cost, s.last_cost, s.value_at_cost, s.batches[0].unit_cost, s.movements[0].cost_total]).toEqual([null, null, 0, null, 0]);
    const full = (await loadProductStock(db, "p1"))!;
    expect([full.avg_cost, full.batches[0].unit_cost]).toEqual([75, 70]);
    db.close();
  });
});
