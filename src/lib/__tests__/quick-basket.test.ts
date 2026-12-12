import { describe, expect, it } from "vitest";

import { addChip, basketMatches, chipsTotal, mergeLines, missingTerms, parseSellParam, planEnter, planTab, quickBasketHref, resolveItems } from "../quick-basket";
import { parseQuickBasket } from "../quick-sell";

const P = [
  { id: "a-1", name: "Coca-Cola 1L", barcodes: [], unit: "EACH" },
  { id: "a-2", name: "Coca-Cola 33cl", barcodes: [], unit: "EACH" },
  { id: "b-1", name: "Chips Lays", barcodes: [], unit: "EACH" },
  { id: "c-1", name: "Lentille", barcodes: [], unit: "KG" },
];
const bk = (t: string) => parseQuickBasket(t);

describe("mergeLines / href / deep link", () => {
  it("merges the same product", () => {
    expect(mergeLines([{ productId: "a", quantity: 1 }, { productId: "b", quantity: 2 }, { productId: "a", quantity: 2.5 }])).toEqual([
      { productId: "a", quantity: 3.5 },
      { productId: "b", quantity: 2 },
    ]);
  });
  it("builds and parses the href both ways", () => {
    const href = quickBasketHref([{ productId: "a-1", quantity: 3 }, { productId: "c-1", quantity: 0.5 }]);
    expect(href).toBe("/pos?sell=a-1:3,c-1:0.5");
    const sell = new URL(href!, "http://x").searchParams.get("sell");
    expect(parseSellParam(sell)).toEqual([{ productId: "a-1", quantity: 3 }, { productId: "c-1", quantity: 0.5 }]);
    expect(quickBasketHref([])).toBeNull();
  });
  it("keeps the old form", () => {
    expect(parseSellParam("abc-123", "2")).toEqual([{ productId: "abc-123", quantity: 2 }]);
    expect(parseSellParam("abc-123")).toEqual([{ productId: "abc-123", quantity: 1 }]);
  });
  it("ignores bad input", () => {
    expect(parseSellParam(null)).toEqual([]);
    expect(parseSellParam("")).toEqual([]);
    expect(parseSellParam("a:0,b:x,c:2,d e:1,:3")).toEqual([{ productId: "c", quantity: 2 }]);
    expect(parseSellParam("abc", "-1")).toEqual([]);
    expect(parseSellParam("abc", "nope")).toEqual([]);
    expect(parseSellParam("a:1,a:2")).toEqual([{ productId: "a", quantity: 3 }]);
  });
});

describe("resolveItems", () => {
  it("takes the best match, the highlighted product for the highlighted item", () => {
    const k = bk("3 chips + 2 coca")!;
    expect(resolveItems(k, P).map((r) => r.product?.id)).toEqual(["b-1", "a-1"]);
    expect(resolveItems(k, P, { index: 1, productId: "a-2" }).map((r) => r.product?.id)).toEqual(["b-1", "a-2"]);
    expect(resolveItems(bk("2 coca + 3 chips")!, P, { index: 0, productId: "a-2" }).map((r) => r.product?.id)).toEqual(["a-2", "b-1"]);
  });
  it("rounds whole-unit quantities, keeps weights", () => {
    const r = resolveItems(bk("2.5 chips + 0.5 lentille")!, P);
    expect(r.map((x) => x.quantity)).toEqual([3, 0.5]);
  });
  it("no match gives a null product", () => {
    expect(resolveItems(bk("3 zzzz")!, P)[0].product).toBeNull();
  });
});

describe("basketMatches / missingTerms", () => {
  it("lists the matches of every typed item, in typed order", () => {
    const rows = basketMatches(bk("3 coca + 2.5 chips + 0.5 lentille"), P);
    expect(rows.map((r) => [r.index, r.product.id, r.quantity])).toEqual([[0, "a-1", 3], [0, "a-2", 3], [1, "b-1", 3], [2, "c-1", 0.5]]);
  });
  it("one item gets the longer list, several a short one each", () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ id: `k-${i}`, name: `Coca ${i}`, barcodes: [], unit: "EACH" }));
    expect(basketMatches(bk("3 coca"), many)).toHaveLength(5);
    expect(basketMatches(bk("3 coca + 2 coca"), many).map((r) => r.index)).toEqual([0, 0, 0, 1, 1, 1]);
    expect(basketMatches(null, many)).toEqual([]);
  });
  it("an item with no match gives no row and is named", () => {
    const k = bk("3 coca + 2 zzzz + 1 chips");
    expect(basketMatches(k, P).map((r) => r.index)).toEqual([0, 0, 2]);
    expect(missingTerms(k, P)).toEqual(["zzzz"]);
    expect(missingTerms(bk("3 coca + 2 zzzz"), P, true)).toEqual([]);
    expect(missingTerms(bk("3 zzzz + 2 coca"), P, true)).toEqual(["zzzz"]);
  });
});

describe("planTab", () => {
  it("adds the highlighted match of the single item and empties the input", () => {
    const plan = planTab(bk("3 coca"), P, { index: 0, productId: "a-2" });
    expect(plan).toMatchObject({ kind: "add", quantity: 3, rest: "" });
    expect(plan && plan.kind === "add" && plan.product.id).toBe("a-2");
  });
  it("with several items adds the highlighted row's item and keeps the others", () => {
    const second = planTab(bk("3 coca + 2 chips"), P, { index: 1, productId: "b-1" });
    expect(second).toMatchObject({ kind: "add", quantity: 2, rest: "3 coca" });
    expect(second && second.kind === "add" && second.product.id).toBe("b-1");
    const first = planTab(bk("3 coca + 2 chips"), P, { index: 0, productId: "a-2" });
    expect(first).toMatchObject({ kind: "add", quantity: 3, rest: "2 chips" });
    expect(first && first.kind === "add" && first.product.id).toBe("a-2");
  });
  it("with no highlighted row adds the first item by best match", () => {
    const plan = planTab(bk("3 coca + 2 chips"), P);
    expect(plan).toMatchObject({ kind: "add", rest: "2 chips" });
    expect(plan && plan.kind === "add" && plan.product.id).toBe("a-1");
  });
  it("reports an item with no match", () => {
    expect(planTab(bk("3 zzzz"), P)).toEqual({ kind: "missing", term: "zzzz" });
  });
  it("null when nothing is typed as a basket", () => {
    expect(planTab(bk("coca"), P)).toBeNull();
  });
});

describe("planEnter", () => {
  it("resolves everything, merges the same product, reports the rest", () => {
    const plan = planEnter(bk("3 coca + 1 coca + 2 zzzz + 4 chips"), P);
    expect(plan.added.map((a) => [a.product.id, a.quantity])).toEqual([["a-1", 4], ["b-1", 4]]);
    expect(plan.missing).toEqual(["zzzz"]);
    expect(plan.rest).toBe("2 zzzz");
  });
  it("an empty plan when it is not a basket", () => {
    expect(planEnter(null, P)).toEqual({ added: [], missing: [], rest: "" });
  });
});

describe("chips", () => {
  const chip = (productId: string, quantity: number, unitPrice = 100) => ({ productId, name: productId, quantity, unitPrice, unit: "EACH" });
  it("merges a product added twice and totals", () => {
    const chips = addChip(addChip([chip("a", 1, 120)], chip("b", 2, 50)), chip("a", 2, 120));
    expect(chips).toHaveLength(2);
    expect(chips[0].quantity).toBe(3);
    expect(chipsTotal(chips)).toBe(460);
  });
});
