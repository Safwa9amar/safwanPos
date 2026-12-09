import { describe, expect, it } from "vitest";

import { cartonLine } from "@/lib/carton";
import { resolveLinePrice, withLinePrice } from "@/lib/line-price";
import { anyPriceLevels, applyLevel, itemAtLevel, levelPrice } from "@/lib/price-levels";
import type { CartItem } from "@/types";

const milk = { price: 100, price2: 90, price3: 80 };
const line = (over: Partial<CartItem> = {}): CartItem => ({ productId: "p1", name: "Milk", price: 100, quantity: 2, stock: 10, unit: "EACH", ...over });

describe("price levels", () => {
  it("resolves a level price, or none", () => {
    expect(levelPrice(milk, 2)).toBe(90);
    expect(levelPrice(milk, 3)).toBe(80);
    expect(levelPrice(milk, 1)).toBeNull();
    expect(levelPrice({ price: 100, price2: null }, 2)).toBeNull();
    expect(levelPrice({ price: 100, price2: 0 }, 2)).toBeNull();
  });
  it("shows the switch only when some product has a level price", () => {
    expect(anyPriceLevels([{ price: 1 }, { price: 2, price2: null, price3: null }])).toBe(false);
    expect(anyPriceLevels([{ price: 1 }, { price: 2, price3: 1.5 }])).toBe(true);
  });
  it("charges the level price as a typed price over the retail price", () => {
    expect(itemAtLevel(line(), milk, 2)).toEqual(line({ price: 90, listPrice: 100, manual: "override", level: 2 }));
  });
  it("keeps retail for a product without that level", () => {
    expect(itemAtLevel(line(), { price: 100, price3: 80 }, 2)).toEqual(line());
  });
  it("goes back to retail, and from level 2 to level 3", () => {
    const at2 = itemAtLevel(line(), milk, 2);
    expect(itemAtLevel(at2, milk, 1)).toEqual(line());
    expect(itemAtLevel(at2, milk, 3)).toMatchObject({ price: 80, listPrice: 100, level: 3 });
  });
  it("leaves a hand price, a carton and a pack alone", () => {
    const hand = line({ price: 95, listPrice: 100, manual: "discount" });
    expect(itemAtLevel(hand, milk, 2)).toBe(hand);
    const carton = cartonLine({ id: "p1", name: "Milk", price: 100, stock: 5, unit: "EACH", packQty: 6, packPrice: 500 })!;
    expect(itemAtLevel(carton, milk, 3)).toBe(carton);
    const pack = line({ productId: "pack:1", packId: "1" });
    expect(itemAtLevel(pack, milk, 2)).toBe(pack);
  });
  it("applies to a whole cart by product", () => {
    const items = [line(), line({ productId: "p2", name: "Rice", price: 50 })];
    const out = applyLevel(items, 3, (id) => (id === "p1" ? milk : { price: 50 }));
    expect(out.map((i) => i.price)).toEqual([80, 50]);
  });
  it("a hand price on a level line replaces the level (and it stays when the level changes)", () => {
    const at2 = itemAtLevel(line(), milk, 2);
    const r = resolveLinePrice({ role: "owner", settings: { priceEdit: "managers", maxDiscountPercent: 0 }, list: 100, mode: "price", value: 85 });
    if (!r.ok) throw new Error("expected ok");
    const hand = withLinePrice(at2, r);
    expect(hand).toMatchObject({ price: 85, listPrice: 100, manual: "override" });
    expect("level" in hand).toBe(false);
    expect(itemAtLevel(hand, milk, 3)).toBe(hand);
  });
});
