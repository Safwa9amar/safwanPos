import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { COST_TABLES, canHoldCosts, clearCosts, ZERO_ID } from "@/lib/offline/costs";
import { PosLocalDb, getMeta, setMeta } from "@/lib/offline/db";

describe("costs", () => {
  it("only the owner and managers hold costs", () => {
    expect(["owner", "manager", "cashier", "repair", null, undefined].map((r) => canHoldCosts(r))).toEqual([true, true, false, false, false, false]);
  });
  it("names the three restricted tables", () => {
    expect([...COST_TABLES]).toEqual(["product_costs", "stock_batches", "stock_movements"]);
    expect(ZERO_ID).toMatch(/^0{8}-0{4}-0{4}-0{4}-0{12}$/);
  });
  it("clearCosts empties the three cost tables and forgets their cursor, and leaves the rest", async () => {
    const db = new PosLocalDb("costs-clear");
    await db.product_costs.put({ id: "p1", last_cost: 80, avg_cost: 80, value_at_cost: 80, unknown_qty: 0, next_expiry: null, updated_at: "u" });
    await db.stock_batches.put({ id: "b1", product_id: "p1", updated_at: "u" } as never);
    await db.stock_movements.put({ id: "m1", product_id: "p1", created_at: "c", updated_at: "u" } as never);
    await db.products.put({ id: "p1", title: "Milk", image: "", category: "", barcodes: [], price: 1, stock: 1, min_stock: 0, sale_unit: "each", updated_at: "u" });
    await setMeta(db, "costsCursor", "c");
    await clearCosts(db);
    expect([await db.product_costs.count(), await db.stock_batches.count(), await db.stock_movements.count(), await db.products.count()]).toEqual([0, 0, 0, 1]);
    expect(await getMeta(db, "costsCursor")).toBeUndefined();
    db.close();
  });
});
