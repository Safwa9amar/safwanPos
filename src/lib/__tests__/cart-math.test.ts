import { describe, expect, it } from "vitest";

import { calculateCartTotals, clampDiscount, resolveAmountPaid } from "../cart-math";

describe("calculateCartTotals", () => {
  it("totals a simple basket", () => {
    const totals = calculateCartTotals([
      { price: 100, quantity: 2 },
      { price: 49.5, quantity: 1 },
    ]);
    expect(totals.subtotal).toBe(249.5);
    expect(totals.totalItems).toBe(3);
    expect(totals.totalAmount).toBe(249.5);
  });

  it("keeps weighted lines exact to the cent", () => {
    const totals = calculateCartTotals([{ price: 249.99, quantity: 0.35 }]);
    expect(totals.subtotal).toBe(87.5);
  });

  it("is zero for an empty cart", () => {
    expect(calculateCartTotals([])).toEqual({
      subtotal: 0,
      totalItems: 0,
      totalAmount: 0,
    });
  });
});

describe("clampDiscount", () => {
  it("passes a normal discount through", () => {
    expect(clampDiscount(100, 1000)).toBe(100);
  });

  it("caps a mistyped discount at the basket total", () => {
    // Typing 1000 on a 10 sale used to produce a total of -990, which made the
    // recorded debt negative and skipped the balance update entirely.
    expect(clampDiscount(1000, 10)).toBe(10);
  });

  it("treats a negative or unparseable discount as zero", () => {
    expect(clampDiscount(-50, 1000)).toBe(0);
    expect(clampDiscount("", 1000)).toBe(0);
    expect(clampDiscount(Number.NaN, 1000)).toBe(0);
  });
});

describe("resolveAmountPaid", () => {
  describe("credit sales", () => {
    it("records the full amount as debt when the deposit box is blank", () => {
      // The regression this suite exists for: goods taken now, paid later.
      const result = resolveAmountPaid("CREDIT", "", 500);
      expect(result.amountPaid).toBe(0);
      expect(result.debt).toBe(500);
    });

    it("treats NaN from an empty number input as nothing paid", () => {
      const result = resolveAmountPaid("CREDIT", Number.NaN, 500);
      expect(result.amountPaid).toBe(0);
      expect(result.debt).toBe(500);
    });

    it("treats an explicit zero as nothing paid", () => {
      const result = resolveAmountPaid("CREDIT", 0, 500);
      expect(result.amountPaid).toBe(0);
      expect(result.debt).toBe(500);
    });

    it("records a partial deposit and the remaining debt", () => {
      const result = resolveAmountPaid("CREDIT", 200, 500);
      expect(result.amountPaid).toBe(200);
      expect(result.debt).toBe(300);
    });

    it("caps a deposit at the sale value and never owes a negative debt", () => {
      const result = resolveAmountPaid("CREDIT", 900, 500);
      expect(result.amountPaid).toBe(500);
      expect(result.debt).toBe(0);
    });

    it("leaves no debt when the customer pays in full", () => {
      const result = resolveAmountPaid("CREDIT", 500, 500);
      expect(result.debt).toBe(0);
      expect(result.change).toBe(0);
    });
  });

  describe("cash sales", () => {
    it("returns change and records only the sale value", () => {
      const result = resolveAmountPaid("CASH", 2000, 1450);
      expect(result.amountPaid).toBe(1450);
      expect(result.change).toBe(550);
      expect(result.debt).toBe(0);
    });

    it("records the sale as paid in full when nothing is typed", () => {
      const result = resolveAmountPaid("CASH", "", 1450);
      expect(result.amountPaid).toBe(1450);
      expect(result.change).toBe(0);
    });

    it("gives no change for exact tender", () => {
      expect(resolveAmountPaid("CASH", 1450, 1450).change).toBe(0);
    });

    it("never reports negative change when tender is short", () => {
      expect(resolveAmountPaid("CASH", 1000, 1450).change).toBe(0);
    });
  });

  describe("card sales", () => {
    it("always settles in full with no change", () => {
      const result = resolveAmountPaid("CARD", "", 799.99);
      expect(result.amountPaid).toBe(799.99);
      expect(result.change).toBe(0);
      expect(result.debt).toBe(0);
    });
  });
});
