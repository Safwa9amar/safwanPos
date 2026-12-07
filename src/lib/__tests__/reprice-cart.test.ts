import { describe, expect, it } from "vitest";

import { repriceCart } from "@/lib/reprice-cart";
import type { CartItem } from "@/types";

const line = (over: Partial<CartItem>): CartItem => ({ productId: "p1", name: "Milk", price: 100, quantity: 1, stock: 5, unit: "EACH", ...over });

describe("repriceCart", () => {
  it("leaves an up-to-date cart alone (same line objects)", () => {
    const items = [line({})];
    const r = repriceCart(items, new Map([["p1", { price: 100 }]]), new Map());
    expect(r.changes).toEqual([]);
    expect(r.items[0]).toBe(items[0]);
  });

  it("moves changed lines to the current price and reports old and new", () => {
    const r = repriceCart([line({}), line({ productId: "pack:k", packId: "k", name: "Breakfast", price: 300 })], new Map([["p1", { price: 120 }]]), new Map([["k", { price: 280 }]]));
    expect(r.items.map((i) => i.price)).toEqual([120, 280]);
    expect(r.changes).toEqual([{ name: "Milk", oldPrice: 100, newPrice: 120 }, { name: "Breakfast", oldPrice: 300, newPrice: 280 }]);
  });

  it("removes products and packs that no longer exist", () => {
    const r = repriceCart([line({}), line({ productId: "pack:k", packId: "k", price: 300 })], new Map(), new Map());
    expect(r.items).toEqual([]);
    expect(r.changes.map((c) => c.newPrice)).toEqual([null, null]);
  });

  it("ignores floating-point noise", () => {
    expect(repriceCart([line({ price: 0.1 + 0.2 })], new Map([["p1", { price: 0.3 }]]), new Map()).changes).toEqual([]);
  });

  describe("manual prices", () => {
    const discounted = line({ price: 80, listPrice: 100, manual: "discount" });

    it("keeps the charged price and refreshes the list price from today's catalogue", () => {
      const r = repriceCart([discounted], new Map([["p1", { price: 120 }]]), new Map());
      expect(r.changes).toEqual([]);
      expect(r.items[0]).toMatchObject({ price: 80, listPrice: 120, manual: "discount" });
    });

    it("leaves a manual line alone when its list price is already today's", () => {
      const r = repriceCart([discounted], new Map([["p1", { price: 100 }]]), new Map());
      expect(r.items[0]).toBe(discounted);
      expect(r.changes).toEqual([]);
    });

    it("drops a discount when today's price fell BELOW the charged price", () => {
      const r = repriceCart([discounted], new Map([["p1", { price: 70 }]]), new Map());
      expect(r.items[0]).toEqual(line({ price: 70 }));
      expect(r.changes).toEqual([{ name: "Milk", oldPrice: 80, newPrice: 70 }]);
    });

    it("drops the mark when today's price equals the charged price", () => {
      const r = repriceCart([discounted], new Map([["p1", { price: 80 }]]), new Map());
      expect(r.items[0]).toEqual(line({ price: 80 }));
      expect(r.changes).toEqual([]);
    });

    it("keeps an override (typed price) even when today's price is lower", () => {
      const override = line({ price: 90, listPrice: 100, manual: "override" });
      const r = repriceCart([override], new Map([["p1", { price: 70 }]]), new Map());
      expect(r.items[0]).toMatchObject({ price: 90, listPrice: 70, manual: "override" });
      expect(r.changes).toEqual([]);
    });

    it("still removes a manual line whose product is gone", () => {
      const r = repriceCart([discounted], new Map(), new Map());
      expect(r.items).toEqual([]);
      expect(r.changes).toEqual([{ name: "Milk", oldPrice: 80, newPrice: null }]);
    });
  });
});
