import { describe, expect, it } from "vitest";
import { RANGE_ZONE, fieldTab, lacksBuyPrice, onlineState, oversoldCount, rangeMarker, stockIsLow } from "@/lib/product-edit";

const range = { min: 200, max: 300 };

describe("rangeMarker", () => {
  it("is null without a range or a price", () => {
    expect(rangeMarker(null, 250)).toBeNull();
    expect(rangeMarker(range, 0)).toBeNull();
    expect(rangeMarker(range, Number.NaN)).toBeNull();
  });
  it("puts the reference in the middle and the limits on the zone edges", () => {
    expect(rangeMarker(range, 250)).toEqual({ pct: 50, inside: true });
    expect(rangeMarker(range, 200)).toEqual({ pct: RANGE_ZONE.start, inside: true });
    expect(rangeMarker(range, 300)).toEqual({ pct: RANGE_ZONE.end, inside: true });
  });
  it("flags and clamps a price outside the range", () => {
    expect(rangeMarker(range, 150)?.inside).toBe(false);
    expect(rangeMarker(range, 1000)).toEqual({ pct: 98, inside: false });
    expect(rangeMarker(range, 1)).toEqual({ pct: 2, inside: false });
  });
});

describe("badges", () => {
  it("online state", () => {
    expect(onlineState("approved", 250)).toBe("visible");
    expect(onlineState("approved", 0)).toBe("unpriced");
    expect(onlineState("pending", 250)).toBe("review");
    expect(onlineState("rejected", 250)).toBe("rejected");
  });
  it("low stock", () => {
    expect(stockIsLow(0, 0)).toBe(true);
    expect(stockIsLow(-3, 5)).toBe(true);
    expect(stockIsLow(5, 5)).toBe(true);
    expect(stockIsLow(6, 5)).toBe(false);
    expect(stockIsLow(1, 0)).toBe(false);
  });
  it("oversold", () => {
    expect(oversoldCount(-25, 0)).toBe(25);
    expect(oversoldCount(-25, 20)).toBe(20);
    expect(oversoldCount(4, 0)).toBe(0);
  });
  it("buy price", () => {
    expect(lacksBuyPrice(null, null, 0)).toBe(true);
    expect(lacksBuyPrice(10, null, 0)).toBe(false);
    expect(lacksBuyPrice(10, 10, 2)).toBe(true);
  });
});

describe("fieldTab", () => {
  it("sends the low-stock alert to the stock tab, the rest to details", () => {
    expect(fieldTab("minStock")).toBe("stock");
    expect(fieldTab("price")).toBe("details");
    expect(fieldTab("barcodes")).toBe("details");
  });
});
