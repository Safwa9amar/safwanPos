import { describe, expect, it } from "vitest";

import {
  isZeroMoney,
  moneyEquals,
  roundMoney,
  sumMoney,
  toMoney,
} from "../money";

describe("roundMoney", () => {
  it("rounds to two decimal places", () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(2.344)).toBe(2.34);
    expect(roundMoney(2.345)).toBe(2.35);
  });

  it("removes the float residue that line totals produce", () => {
    // 0.1 kg at 10.01 is the shape of a weighted-goods line.
    expect(0.1 * 3).not.toBe(0.3);
    expect(roundMoney(0.1 * 3)).toBe(0.3);
    expect(roundMoney(1.1 * 3)).toBe(3.3);
  });

  it("treats non-finite input as zero rather than propagating NaN", () => {
    expect(roundMoney(Number.NaN)).toBe(0);
    expect(roundMoney(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("leaves whole numbers alone", () => {
    expect(roundMoney(0)).toBe(0);
    expect(roundMoney(1500)).toBe(1500);
  });
});

describe("sumMoney", () => {
  it("sums without accumulating float error", () => {
    expect(sumMoney([0.1, 0.2])).toBe(0.3);
    expect(sumMoney([19.99, 5.01, 0.1])).toBe(25.1);
  });

  it("returns zero for an empty basket", () => {
    expect(sumMoney([])).toBe(0);
  });

  it("stays exact over many small lines", () => {
    const lines = Array.from({ length: 100 }, () => 0.07);
    expect(sumMoney(lines)).toBe(7);
  });
});

describe("toMoney", () => {
  it("parses numeric strings from form inputs", () => {
    expect(toMoney("12.50")).toBe(12.5);
    expect(toMoney("0")).toBe(0);
  });

  it("falls back for the values a blank or bad input produces", () => {
    // This is the exact shape of the bug that erased credit-sale debt: a blank
    // number input parses to NaN, and NaN was being treated as "paid in full".
    expect(toMoney("")).toBe(0);
    expect(toMoney(Number.NaN)).toBe(0);
    expect(toMoney(undefined)).toBe(0);
    expect(toMoney(null)).toBe(0);
    expect(toMoney("abc")).toBe(0);
  });

  it("rejects negative amounts", () => {
    expect(toMoney(-5)).toBe(0);
    expect(toMoney("-5")).toBe(0);
  });

  it("honours an explicit fallback", () => {
    expect(toMoney("", 99)).toBe(99);
  });
});

describe("moneyEquals / isZeroMoney", () => {
  it("compares to the cent", () => {
    expect(moneyEquals(0.1 + 0.2, 0.3)).toBe(true);
    expect(moneyEquals(1.0, 1.004)).toBe(true);
    expect(moneyEquals(1.0, 1.01)).toBe(false);
  });

  it("recognises a drifted zero balance", () => {
    // A customer balance mutated by repeated increment/decrement lands here,
    // and a raw `!== 0` check would wrongly report an outstanding debt.
    const drifted = 0.1 + 0.2 - 0.3;
    expect(drifted).not.toBe(0);
    expect(isZeroMoney(drifted)).toBe(true);
  });
});

describe("formatMoney", () => {
  it("shows DZD as Da in en/fr and as دج in Arabic", async () => {
    const { formatMoney } = await import("../money");
    expect(formatMoney(1250, "en")).toBe("1,250.00 Da");
    expect(formatMoney(1250, "fr").replace(/\s/g, " ")).toBe("1 250,00 Da");
    expect(formatMoney(5, "ar")).toContain("دج");
  });
});
