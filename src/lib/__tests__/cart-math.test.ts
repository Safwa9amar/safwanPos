import { describe, expect, it } from "vitest";

import { calculateCartTotals, cashSuggestions, clampDiscount, lineTotal, resolveAmountPaid, splitCreditPayment, unitsInCarts } from "../cart-math";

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

describe("lineTotal (matches the server to the centime)", () => {
  it("rounds half up on the exact decimal product", () => {
    expect(lineTotal(148.7, 0.25)).toBe(37.18);
    expect(lineTotal(25, 2.529)).toBe(63.23);
    expect(lineTotal(148.89, 1.5)).toBe(223.34);
    expect(lineTotal(110, 2)).toBe(220);
    expect(lineTotal(249.99, 0.35)).toBe(87.5);
  });

  it("agrees with an exact BigInt reference on thousands of random lines", () => {
    // Reference: price as a 2-decimal string, qty as a 3-decimal string, exact integer product, half up.
    const reference = (price: number, qty: number): number => {
      const p = BigInt(price.toFixed(2).replace(".", ""));
      const q = BigInt(qty.toFixed(3).replace(".", ""));
      return Number((p * q + BigInt(500)) / BigInt(1000)) / 100;
    };
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 5000; i++) {
      const price = Math.round(rnd() * 100000) / 100;
      const qty = Math.round(rnd() * 20000) / 1000 + 0.001;
      expect(lineTotal(price, qty)).toBe(reference(price, qty));
    }
  });

  it("totals a basket with the same per-line rule", () => {
    expect(calculateCartTotals([{ price: 148.7, quantity: 0.25 }, { price: 25, quantity: 2.529 }]).totalAmount).toBe(100.41);
  });
});

describe("cashSuggestions", () => {
  it("offers the next round banknote amounts above the total, smallest first", () => {
    expect(cashSuggestions(260)).toEqual([300, 400, 500, 1000]);
    expect(cashSuggestions(1250)).toEqual([1300, 1400, 1500, 2000]);
  });
  it("skips a figure equal to the total and removes duplicates", () => {
    expect(cashSuggestions(1000)).toEqual([2000]);
    expect(cashSuggestions(500)).toEqual([600, 1000, 2000]);
  });
  it("offers nothing for an empty sale", () => {
    expect(cashSuggestions(0)).toEqual([]);
  });
});

describe("unitsInCarts", () => {
  it("adds up a product across every open cart, including weighed quantities", () => {
    const units = unitsInCarts([
      { items: [{ productId: "a", quantity: 2 }, { productId: "b", quantity: 0.35 }] },
      { items: [{ productId: "a", quantity: 1 }, { productId: "b", quantity: 0.4 }] },
    ]);
    expect(units.get("a")).toBe(3);
    expect(units.get("b")).toBe(0.75);
  });
  it("skips empty carts and pack lines saved without product ids", () => {
    const units = unitsInCarts([
      { items: [{ productId: "pack:1", quantity: 2, packId: "1" }] },
      { items: [{ productId: "pack:1", quantity: 2, packId: "1", packItems: [{ quantity: 1, freeQty: 0 }] }] },
      { items: [] },
    ]);
    expect(units.size).toBe(0);
  });
  it("counts a pack's contents (quantity + free units) x the packs in the cart, on top of loose units", () => {
    const units = unitsInCarts([
      { items: [{ productId: "m", quantity: 1 }, { productId: "pack:1", quantity: 2, packId: "1", packItems: [{ productId: "m", quantity: 2, freeQty: 1 }, { productId: "b", quantity: 1, freeQty: 0 }] }] },
    ]);
    expect(units.get("m")).toBe(7);
    expect(units.get("b")).toBe(2);
  });
});

describe("splitCreditPayment", () => {
  it("leaves a debt when less than the total is handed over", () => {
    expect(splitCreditPayment(30, 80, 13700)).toEqual({ salePaid: 30, debt: 50, oldDebtPaid: 0, change: 0 });
    expect(splitCreditPayment("", 80, 13700)).toEqual({ salePaid: 0, debt: 80, oldDebtPaid: 0, change: 0 });
  });
  it("pays the sale, then the old balance, with the surplus", () => {
    expect(splitCreditPayment(5000, 80, 13700)).toEqual({ salePaid: 80, debt: 0, oldDebtPaid: 4920, change: 0 });
    expect(splitCreditPayment(80, 80, 13700)).toEqual({ salePaid: 80, debt: 0, oldDebtPaid: 0, change: 0 });
  });
  it("caps the old-debt payment at the balance and returns the rest as change", () => {
    expect(splitCreditPayment(500, 80, 100)).toEqual({ salePaid: 80, debt: 0, oldDebtPaid: 100, change: 320 });
  });
  it("never pays down a customer who owes nothing or is in credit", () => {
    expect(splitCreditPayment(200, 80, 0)).toEqual({ salePaid: 80, debt: 0, oldDebtPaid: 0, change: 120 });
    expect(splitCreditPayment(200, 80, -50)).toEqual({ salePaid: 80, debt: 0, oldDebtPaid: 0, change: 120 });
  });
  it("keeps the sale side identical to resolveAmountPaid", () => {
    for (const entered of [0, 10, 80, 5000]) {
      const r = resolveAmountPaid("CREDIT", entered, 80);
      const s = splitCreditPayment(entered, 80, 13700);
      expect(s.salePaid).toBe(r.amountPaid);
      expect(s.debt).toBe(r.debt);
    }
  });
  it("is exact to the cent", () => {
    expect(splitCreditPayment(100.1, 40.05, 60.05)).toEqual({ salePaid: 40.05, debt: 0, oldDebtPaid: 60.05, change: 0 });
  });
});
