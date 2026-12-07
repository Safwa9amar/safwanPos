import { describe, expect, it } from "vitest";

import { decodeScaleBarcode, resolveScaleBarcode } from "@/lib/scale-barcode";
import type { TillSettings } from "@/lib/till-settings";

const on = (over: Partial<Pick<TillSettings, "scaleEnabled" | "scalePrefixes" | "scaleValue">> = {}) => ({ scaleEnabled: true, scalePrefixes: ["20", "21"], scaleValue: "weight" as const, ...over });

describe("decodeScaleBarcode", () => {
  it("reads prefix, item code and the weight in grams", () => {
    expect(decodeScaleBarcode("2012345012508", on())).toEqual({ itemCodes: ["12345", "2012345"], value: 1.25, kind: "weight" });
    expect(decodeScaleBarcode("2100007000011", on())).toEqual({ itemCodes: ["00007", "2100007"], value: 0.001, kind: "weight" });
  });
  it("reads the value as centimes for a price scale", () => {
    expect(decodeScaleBarcode("2012345012508", on({ scaleValue: "price" }))).toEqual({ itemCodes: ["12345", "2012345"], value: 12.5, kind: "price" });
  });
  it("is null when off, when not 13 digits or when the prefix is not listed", () => {
    expect(decodeScaleBarcode("2012345012508", on({ scaleEnabled: false }))).toBeNull();
    expect(decodeScaleBarcode("201234501250", on())).toBeNull();
    expect(decodeScaleBarcode("20123450125081", on())).toBeNull();
    expect(decodeScaleBarcode("20123450125AB", on())).toBeNull();
    expect(decodeScaleBarcode("2212345012508", on())).toBeNull();
    expect(decodeScaleBarcode("6111234567890", on())).toBeNull();
  });
});

const product = (price: number, code: string, id = "p") => ({ id, price, barcodes: [{ code }] });

describe("resolveScaleBarcode", () => {
  it("finds the product by the 5-digit code or by prefix + code", () => {
    const d = decodeScaleBarcode("2012345012508", on())!;
    expect(resolveScaleBarcode(d, [product(100, "99999"), product(240, "12345", "a")])?.product.id).toBe("a");
    expect(resolveScaleBarcode(d, [product(240, "2012345", "b")])?.product.id).toBe("b");
    expect(resolveScaleBarcode(d, [product(240, "55555")])).toBeNull();
  });
  it("weight: quantity in kg and the line total at the product's price", () => {
    const d = decodeScaleBarcode("2012345012508", on())!;
    expect(resolveScaleBarcode(d, [product(240, "12345")])).toMatchObject({ quantity: 1.25, price: 240, lineTotal: 300 });
    expect(resolveScaleBarcode(d, [product(240, "12345")])?.manual).toBeUndefined();
  });
  it("price: the line total is exactly the printed total", () => {
    const d = decodeScaleBarcode("2012345125080", on({ scaleValue: "price" }))!; // 125.08
    const m = resolveScaleBarcode(d, [product(240, "12345")])!;
    expect(m.lineTotal).toBe(125.08);
    expect(m.quantity).toBe(0.521);
    // 0.521 x 240 = 125.04: the price is adjusted so the total matches.
    expect(m.manual).toBe("override");
    expect(Math.round(m.quantity * m.price * 100) / 100).toBeCloseTo(125.08, 2);
  });
  it("price: keeps the catalogue price when rounding is close enough", () => {
    const d = decodeScaleBarcode("2012345100000", on({ scaleValue: "price" }))!; // 100.00
    expect(resolveScaleBarcode(d, [product(200, "12345")])).toMatchObject({ quantity: 0.5, price: 200, lineTotal: 100 });
  });
  it("price: unusable when the product has no price", () => {
    const d = decodeScaleBarcode("2012345100000", on({ scaleValue: "price" }))!;
    expect(resolveScaleBarcode(d, [product(0, "12345")])).toBeNull();
  });
});
