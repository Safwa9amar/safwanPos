import { describe, expect, it } from "vitest";

import { heldIds, hasPendingKind, rowsToApply } from "@/lib/offline/held-rows";

const ops = [
  { opId: "1", kind: "product.create", payload: { product_id: "p1" } },
  { opId: "2", kind: "stock.adjust", payload: { product_id: "p2", direction: "in", qty: 1, sub_reason: "found" } },
  { opId: "3", kind: "category.save", payload: { name: "Dairy" } },
];

describe("held rows", () => {
  it("holds the ids that waiting operations created or changed", () => {
    expect([...heldIds(ops)].sort()).toEqual(["p1", "p2"]);
    expect(hasPendingKind(ops, "product.")).toBe(true);
    expect(hasPendingKind(ops, "supplier.")).toBe(false);
  });
  it("a pull does not overwrite a held product, nor its cost row", () => {
    const held = heldIds(ops);
    const rows = [{ id: "p1", title: "Theirs" }, { id: "p3", title: "New" }];
    expect(rowsToApply("products", rows, held, ops).map((r) => r.id)).toEqual(["p3"]);
    expect(rowsToApply("product_costs", rows, held, ops).map((r) => r.id)).toEqual(["p3"]);
  });
  it("other tables are applied whole", () => {
    expect(rowsToApply("customers", [{ id: "p1" }], heldIds(ops), ops)).toHaveLength(1);
    expect(rowsToApply("stock_movements", [{ id: "p1" }], heldIds(ops), ops)).toHaveLength(1);
  });
  it("the category list is left alone while a category change waits", () => {
    expect(rowsToApply("categories", [{ id: "Dairy" }], heldIds(ops), ops)).toEqual([]);
    expect(rowsToApply("categories", [{ id: "Dairy" }], heldIds([]), [])).toHaveLength(1);
  });
});
