import { describe, expect, it } from "vitest";

import { canChangeLinePrice, discountPercentOf, discountedPrice, hasManualPrice, priceBounds, receiptDiscountPercent, resolveLinePrice, withLinePrice } from "@/lib/line-price";
import type { CartItem } from "@/types";

const managers = { priceEdit: "managers" as const, maxDiscountPercent: 10 };
const everyone = { priceEdit: "everyone" as const, maxDiscountPercent: 10 };
const line = (over: Partial<CartItem> = {}): CartItem => ({ productId: "p1", name: "Milk", price: 100, quantity: 2, stock: 5, unit: "EACH", ...over });

describe("who may change a price", () => {
  it("owner and manager always, a cashier only when the store allows everyone, repair never", () => {
    expect(canChangeLinePrice("owner", managers)).toBe(true);
    expect(canChangeLinePrice("manager", managers)).toBe(true);
    expect(canChangeLinePrice("cashier", managers)).toBe(false);
    expect(canChangeLinePrice("cashier", everyone)).toBe(true);
    expect(canChangeLinePrice("repair", everyone)).toBe(false);
    expect(canChangeLinePrice(null, everyone)).toBe(false);
  });
});

describe("price bounds", () => {
  it("has no limit for owner / manager and list x (1 - max%) .. list for a cashier", () => {
    expect(priceBounds("manager", everyone, 100)).toEqual({ min: 0, max: null });
    expect(priceBounds("cashier", everyone, 100)).toEqual({ min: 90, max: 100 });
    expect(priceBounds("cashier", { maxDiscountPercent: 0 }, 100)).toEqual({ min: 100, max: 100 });
  });
});

describe("resolveLinePrice", () => {
  it("turns a percent or an amount into the discounted unit price", () => {
    expect(discountedPrice(250, "percent", 20)).toBe(200);
    expect(discountedPrice(250, "amount", 30)).toBe(220);
    expect(resolveLinePrice({ role: "manager", settings: managers, list: 250, mode: "percent", value: 20 })).toEqual({ ok: true, price: 200, manual: "discount" });
    expect(resolveLinePrice({ role: "owner", settings: managers, list: 250, mode: "amount", value: 30 })).toEqual({ ok: true, price: 220, manual: "discount" });
  });

  it("a typed price is an override; the manager may raise it, even to zero", () => {
    expect(resolveLinePrice({ role: "manager", settings: managers, list: 100, mode: "price", value: 130 })).toEqual({ ok: true, price: 130, manual: "override" });
    expect(resolveLinePrice({ role: "owner", settings: managers, list: 100, mode: "price", value: 0 })).toEqual({ ok: true, price: 0, manual: "override" });
  });

  it("a cashier is refused when the store keeps prices for managers", () => {
    expect(resolveLinePrice({ role: "cashier", settings: managers, list: 100, mode: "percent", value: 5 })).toEqual({ ok: false, reason: "invalid" });
  });

  it("a cashier stays within max discount, new price counts as a discount, and never above the list", () => {
    expect(resolveLinePrice({ role: "cashier", settings: everyone, list: 100, mode: "percent", value: 10 })).toEqual({ ok: true, price: 90, manual: "discount" });
    expect(resolveLinePrice({ role: "cashier", settings: everyone, list: 100, mode: "percent", value: 11 })).toEqual({ ok: false, reason: "too_low", limit: 90 });
    expect(resolveLinePrice({ role: "cashier", settings: everyone, list: 100, mode: "amount", value: 15 })).toEqual({ ok: false, reason: "too_low", limit: 90 });
    expect(resolveLinePrice({ role: "cashier", settings: everyone, list: 100, mode: "price", value: 89.99 })).toEqual({ ok: false, reason: "too_low", limit: 90 });
    expect(resolveLinePrice({ role: "cashier", settings: everyone, list: 100, mode: "price", value: 92 })).toEqual({ ok: true, price: 92, manual: "override" });
    expect(resolveLinePrice({ role: "cashier", settings: everyone, list: 100, mode: "price", value: 100.01 })).toEqual({ ok: false, reason: "too_high", limit: 100 });
  });

  it("a price equal to the list price means no change", () => {
    expect(resolveLinePrice({ role: "cashier", settings: everyone, list: 100, mode: "price", value: 100 })).toEqual({ ok: true, price: 100, manual: null });
    expect(resolveLinePrice({ role: "manager", settings: managers, list: 100, mode: "percent", value: 0 })).toEqual({ ok: true, price: 100, manual: null });
  });

  it("refuses nonsense", () => {
    for (const [mode, value] of [["percent", 101], ["percent", -1], ["amount", 101], ["price", -5], ["price", NaN]] as const) {
      expect(resolveLinePrice({ role: "manager", settings: managers, list: 100, mode, value }).ok).toBe(false);
    }
  });
});

describe("the cart line", () => {
  it("keeps the list price and marks the change, then goes back cleanly", () => {
    const changed = withLinePrice(line(), { ok: true, price: 80, manual: "discount" });
    expect(changed).toMatchObject({ price: 80, listPrice: 100, manual: "discount" });
    expect(hasManualPrice(changed)).toBe(true);
    // A second change keeps the ORIGINAL list price.
    expect(withLinePrice(changed, { ok: true, price: 70, manual: "override" })).toMatchObject({ price: 70, listPrice: 100, manual: "override" });
    const back = withLinePrice(changed, { ok: true, price: 100, manual: null });
    expect(back).toEqual(line());
    expect("manual" in back || "listPrice" in back).toBe(false);
  });

  it("a pack line is never shown as changed", () => {
    expect(hasManualPrice(line({ packId: "k", manual: "discount", listPrice: 120 }))).toBe(false);
  });

  it("works out the percent shown on the line and on the receipt", () => {
    expect(discountPercentOf(250, 200)).toBe(20);
    expect(discountPercentOf(100, 100)).toBe(0);
    expect(discountPercentOf(100, 120)).toBe(0);
    expect(receiptDiscountPercent(250, 200)).toBe(20);
    expect(receiptDiscountPercent(null, 200)).toBeNull();
    expect(receiptDiscountPercent(100, 120)).toBeNull();
  });
});
