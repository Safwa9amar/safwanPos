import { describe, expect, it } from "vitest";

import { COST_TABLES, canHoldCosts, ZERO_ID } from "@/lib/offline/costs";

describe("costs", () => {
  it("only the owner and managers hold costs", () => {
    expect(["owner", "manager", "cashier", "repair", null, undefined].map((r) => canHoldCosts(r))).toEqual([true, true, false, false, false, false]);
  });
  it("names the three restricted tables", () => {
    expect([...COST_TABLES]).toEqual(["product_costs", "stock_batches", "stock_movements"]);
    expect(ZERO_ID).toMatch(/^0{8}-0{4}-0{4}-0{4}-0{12}$/);
  });
});
