import { describe, expect, it } from "vitest";

import { aliasMap, aliasPayload, aliasPlan, planAliases } from "@/lib/offline/alias-apply";

describe("aliases", () => {
  const rows = [
    { id: "C", server_id: "S", entity: "product" },
    { id: "X", server_id: "Y", entity: "supplier" },
  ];
  it("builds a lookup per entity", () => {
    expect(aliasMap(rows, "product").get("C")).toBe("S");
    expect(aliasMap(rows, "product").has("X")).toBe(false);
  });
  it("re-keys the local row, or drops it when the server's row is already here, or does nothing", () => {
    expect(planAliases([{ id: "C", server_id: "S", entity: "product" }], new Set(["C"]))).toEqual([{ from: "C", to: "S", action: "rekey" }]);
    expect(planAliases([{ id: "C", server_id: "S", entity: "product" }], new Set(["C", "S"]))).toEqual([{ from: "C", to: "S", action: "drop" }]);
    expect(planAliases([{ id: "C", server_id: "S", entity: "product" }], new Set(["other"]))).toEqual([]);
  });
  it("points a waiting operation at the real id", () => {
    const map = aliasMap(rows, "product");
    const payload = { product_id: "C", direction: "in", qty: 1 };
    expect(aliasPayload("stock.adjust", payload, map)).toEqual({ product_id: "S", direction: "in", qty: 1 });
    expect(payload.product_id).toBe("C");
    expect(aliasPayload("product.update", { product_id: "C", base: {}, changes: {} }, map)).toMatchObject({ product_id: "S" });
  });
  it("leaves other ids and other kinds alone, returning the same object", () => {
    const map = aliasMap(rows, "product");
    const p = { product_id: "Z" };
    expect(aliasPayload("stock.adjust", p, map)).toBe(p);
    const q = { name: "Dairy" };
    expect(aliasPayload("category.save", q, map)).toBe(q);
  });
});

describe("aliasPlan", () => {
  const maps = { product: new Map([["C", "S"]]), supplier: new Map([["X", "Y"]]) };
  it("rewrites product and supplier ids in every part of a plan, and keeps the object when nothing matches", () => {
    const plan = {
      stock: [{ productId: "C", delta: 2 }],
      patches: [{ table: "product_costs", id: "C", fields: { last_cost: 1 } }],
      deletes: [{ table: "products", id: "C" }],
      puts: [{ table: "stock_batches", row: { id: "b", product_id: "C" } }],
      balances: [{ table: "suppliers", id: "X", delta: 5 }],
    };
    expect(aliasPlan(plan, maps)).toEqual({
      stock: [{ productId: "S", delta: 2 }],
      patches: [{ table: "product_costs", id: "S", fields: { last_cost: 1 } }],
      deletes: [{ table: "products", id: "S" }],
      puts: [{ table: "stock_batches", row: { id: "b", product_id: "S" } }],
      balances: [{ table: "suppliers", id: "Y", delta: 5 }],
    });
    const other = { stock: [{ productId: "Z", delta: 1 }] };
    expect(aliasPlan(other, maps)).toBe(other);
  });
});
