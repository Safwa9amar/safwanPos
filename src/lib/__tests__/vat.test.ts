import { describe, expect, it } from "vitest";

import { parseVatSettings, vatBreakdown, vatFor } from "../vat";

describe("vatBreakdown", () => {
  it("splits an exact total", () => {
    expect(vatBreakdown(119, 19)).toEqual({ net: 100, vat: 19, total: 119 });
  });
  it("rounds the net and keeps net + vat === total", () => {
    expect(vatBreakdown(100, 19)).toEqual({ net: 84.03, vat: 15.97, total: 100 });
    for (const [total, rate] of [[99.99, 19], [1234.56, 9], [0.01, 19], [58.5, 7], [250, 19]] as const) {
      const b = vatBreakdown(total, rate)!;
      expect(Math.round((b.net + b.vat) * 100)).toBe(Math.round(total * 100));
    }
  });
  it("handles a zero total", () => {
    expect(vatBreakdown(0, 19)).toEqual({ net: 0, vat: 0, total: 0 });
  });
  it("has no VAT at rate 0 or for a bad rate", () => {
    expect(vatBreakdown(100, 0)).toBeNull();
    expect(vatBreakdown(100, Number.NaN)).toBeNull();
    expect(vatBreakdown(100, -5)).toBeNull();
  });
  it("applies to the amount after the whole-sale discount", () => {
    const subtotal = 500;
    const discount = 119 - 0; // customer pays 381
    const b = vatBreakdown(subtotal - discount, 19)!;
    expect(b.total).toBe(381);
    expect(b).toEqual({ net: 320.17, vat: 60.83, total: 381 });
  });
});

describe("vatFor", () => {
  it("is null unless the shop turned VAT on", () => {
    expect(vatFor(119, null)).toBeNull();
    expect(vatFor(119, { vatMode: "none", vatRate: 19 })).toBeNull();
  });
  it("uses the saved rate, defaulting to 19", () => {
    expect(vatFor(119, { vatMode: "included", vatRate: 19 })).toEqual({ net: 100, vat: 19, total: 119, rate: 19 });
    expect(vatFor(109, { vatMode: "included", vatRate: 9 })?.net).toBe(100);
    expect(vatFor(119, { vatMode: "included" })?.rate).toBe(19);
  });
});

describe("parseVatSettings", () => {
  it("reads numbers and strings", () => {
    expect(parseVatSettings({ vat_mode: "included", vat_rate: 9 })).toEqual({ vatMode: "included", vatRate: 9 });
    expect(parseVatSettings({ vat_mode: "included", vat_rate: "7.5" })).toEqual({ vatMode: "included", vatRate: 7.5 });
  });
  it("defaults to off, and to 19 when on without a rate", () => {
    expect(parseVatSettings({})).toEqual({ vatMode: "none", vatRate: null });
    expect(parseVatSettings({ vat_mode: "included" })).toEqual({ vatMode: "included", vatRate: 19 });
  });
});
