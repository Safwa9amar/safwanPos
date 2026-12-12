import { describe, expect, it } from "vitest";

import { amountForQuantity, isValidQuantity, parseAmount, parseWeight, quantityForAmount, toFieldText } from "../weigh";

describe("parseWeight", () => {
  it("keeps 3 decimals", () => {
    expect(parseWeight("0.5")).toBe(0.5);
    expect(parseWeight("1.23456")).toBe(1.235);
  });
  it("rejects empty, invalid and out-of-range input", () => {
    expect(parseWeight("")).toBeNull();
    expect(parseWeight("abc")).toBeNull();
    expect(parseWeight("0")).toBeNull();
    expect(parseWeight("0.0004")).toBeNull();
    expect(parseWeight("-1")).toBeNull();
    expect(parseWeight("1000000")).toBeNull();
  });
});

describe("parseAmount", () => {
  it("accepts positive money only", () => {
    expect(parseAmount("40")).toBe(40);
    expect(parseAmount("12.345")).toBe(12.35);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
  });
});

describe("quantityForAmount", () => {
  it("rounds to 3 decimals", () => {
    expect(quantityForAmount(450, 40)).toBe(0.089);
    expect(quantityForAmount(100, 250)).toBe(2.5);
  });
  it("is null without a price or an amount", () => {
    expect(quantityForAmount(0, 40)).toBeNull();
    expect(quantityForAmount(450, 0)).toBeNull();
    expect(quantityForAmount(450, NaN)).toBeNull();
  });
  it("can fall below the minimum (caller validates)", () => {
    const q = quantityForAmount(450, 0.1);
    expect(q).toBe(0);
    expect(isValidQuantity(q)).toBe(false);
  });
});

describe("amountForQuantity", () => {
  it("is the real line total, which can differ from the typed amount", () => {
    expect(amountForQuantity(450, quantityForAmount(450, 40) as number)).toBe(40.05);
  });
});

describe("toFieldText", () => {
  it("drops trailing zeros", () => {
    expect(toFieldText(2.5, 3)).toBe("2.5");
    expect(toFieldText(40.05, 2)).toBe("40.05");
    expect(toFieldText(3, 2)).toBe("3");
  });
});
