import { describe, expect, it } from "vitest";

import { cartonLine } from "@/lib/carton";
import { repriceCart } from "@/lib/reprice-cart";
import type { CartItem } from "@/types";

const water = { id: "p1", name: "Water", price: 10, stock: 100, unit: "EACH", packQty: 24, packPrice: 216 };
const today = (over: Record<string, unknown> = {}) => new Map([["p1", { price: 10, pack_qty: 24, pack_price: 216, price_2: null, price_3: null, ...over }]]);
const loose = (over: Partial<CartItem> = {}): CartItem => ({ productId: "p1", name: "Water", price: 10, quantity: 3, stock: 100, unit: "EACH", ...over });

describe("repriceCart: cartons", () => {
  it("leaves an up-to-date carton line alone", () => {
    const c = cartonLine(water, 2)!;
    const r = repriceCart([loose(), c], today(), new Map());
    expect(r.changes).toEqual([]);
    expect(r.items[1]).toEqual(c);
  });
  it("keeps a carton a carton at today's carton price and size (same number of cartons)", () => {
    const r = repriceCart([cartonLine(water, 2)!], today({ pack_price: 240, pack_qty: 12 }), new Map());
    expect(r.items[0]).toMatchObject({ price: 20, quantity: 24, listPrice: 10, manual: "override", carton: { qty: 12, price: 20 } });
    expect(r.changes).toEqual([{ name: "Water", oldPrice: 9, newPrice: 20 }]);
  });
  it("turns it into a normal line at the list price when the product lost its carton", () => {
    const r = repriceCart([cartonLine(water, 2)!], today({ pack_qty: null, pack_price: null }), new Map());
    expect(r.items[0]).toEqual({ productId: "p1", name: "Water", price: 10, quantity: 48, stock: 100, unit: "EACH" });
    expect(r.changes).toEqual([{ name: "Water", oldPrice: 9, newPrice: 10 }]);
  });
  it("removes the carton line with its product", () => {
    expect(repriceCart([cartonLine(water)!], new Map(), new Map()).items).toEqual([]);
  });
});

describe("repriceCart: price levels", () => {
  const lvl = (price = 90): CartItem => loose({ price, listPrice: 100, manual: "override", level: 2 });
  it("refreshes a level line from today's level price, not as a cashier override", () => {
    const r = repriceCart([lvl()], today({ price: 100, price_2: 85 }), new Map());
    expect(r.items[0]).toMatchObject({ price: 85, listPrice: 100, manual: "override", level: 2 });
    expect(r.changes).toEqual([{ name: "Water", oldPrice: 90, newPrice: 85 }]);
  });
  it("leaves it alone when nothing changed", () => {
    const item = lvl();
    const r = repriceCart([item], today({ price: 100, price_2: 90 }), new Map());
    expect(r.changes).toEqual([]);
    expect(r.items[0]).toBe(item);
  });
  it("goes back to retail when the product lost the level price", () => {
    const r = repriceCart([lvl()], today({ price: 100, price_2: null }), new Map());
    expect(r.items[0]).toEqual(loose({ price: 100 }));
    expect(r.changes).toEqual([{ name: "Water", oldPrice: 90, newPrice: 100 }]);
  });
  it("a hand-priced line still keeps its hand price", () => {
    const hand = loose({ price: 95, listPrice: 100, manual: "override" });
    expect(repriceCart([hand], today({ price: 100, price_2: 85 }), new Map()).items[0]).toBe(hand);
  });
});
