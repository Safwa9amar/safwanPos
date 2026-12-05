import { describe, expect, it } from "vitest";

import { computeNeeds, opCreates, opMovements, opRefs } from "@/lib/offline/op-links";

describe("op links", () => {
  it("knows what an operation creates and references", () => {
    expect(opCreates("product.create", { product_id: "p1" })).toEqual(["p1"]);
    expect(opRefs("stock.adjust", { product_id: "p1" })).toEqual(["p1"]);
    expect(opCreates("sale.create", {})).toEqual([]);
    expect(opRefs("unknown.kind", {})).toEqual([]);
    expect(opRefs("stock.adjust", null)).toEqual([]);
  });
  it("describes the stock movement a waiting adjustment will make", () => {
    expect(opMovements("stock.adjust", { product_id: "p1", direction: "out", qty: 2, sub_reason: "lost", note: "x" }, "p1")).toEqual([
      { qty: -2, reason: "adjustment_out", sub_reason: "lost", note: "x" },
    ]);
    expect(opMovements("stock.adjust", { product_id: "p1", direction: "in", qty: 2, sub_reason: "found" }, "p2")).toEqual([]);
  });
  it("an operation that uses a product made offline depends on the operation that makes it", () => {
    const waiting = [{ opId: "make", kind: "product.create", payload: { product_id: "p1" } }];
    expect(computeNeeds(waiting, "stock.adjust", { product_id: "p1" })).toEqual(["make"]);
    expect(computeNeeds(waiting, "stock.adjust", { product_id: "p9" })).toEqual([]);
    expect(computeNeeds(waiting, "product.create", { product_id: "p2" })).toEqual([]);
  });
  it("stops depending once the earlier operation is settled (it is no longer in the waiting list)", () => {
    expect(computeNeeds([], "product.update", { product_id: "p1" })).toEqual([]);
  });
});
