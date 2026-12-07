import { describe, expect, it } from "vitest";

import {
  clampReturnQty,
  discountRatio,
  lineReturnAmount,
  netAfterReturns,
  priorRefunds,
  refundSplit,
  returnLineStates,
  returnValue,
  returnableQty,
  roundQty,
  selectableLines,
} from "../sale-return";

describe("returnableQty", () => {
  it("is sold minus already returned", () => {
    expect(returnableQty(5, 2)).toBe(3);
    expect(returnableQty(5, undefined)).toBe(5);
    expect(returnableQty(5, null)).toBe(5);
  });
  it("never goes below 0", () => {
    expect(returnableQty(2, 2)).toBe(0);
    expect(returnableQty(2, 3)).toBe(0);
  });
  it("keeps weighed quantities at 3 decimals", () => {
    expect(returnableQty(1.5, 0.1 + 0.2)).toBe(1.2);
    expect(returnableQty(2.345, 1.001)).toBe(1.344);
    expect(roundQty(0.30000000000000004)).toBe(0.3);
  });
});

describe("lineReturnAmount", () => {
  it("is quantity × price without a discount", () => {
    expect(lineReturnAmount(2, 150, 1000, 0)).toBe(300);
  });
  it("reduces by the whole-sale discount in proportion (the stored total is BEFORE the discount)", () => {
    // subtotal 1000, discount 100 → 10 % off: 2 × 150 = 300 → 270
    expect(lineReturnAmount(2, 150, 1000, 100)).toBe(270);
  });
  it("rounds the line, then the reduced amount, to 2 decimals", () => {
    expect(lineReturnAmount(3, 3.33, 100, 7)).toBe(9.29); // 9.99 × 0.93 = 9.2907
  });
  it("does not reduce when the total is 0 or the discount is 0", () => {
    expect(lineReturnAmount(1, 50, 0, 10)).toBe(50);
    expect(discountRatio(0, 10)).toBe(0);
    expect(discountRatio(100, 0)).toBe(0);
  });
  it("prices weighed quantities with 3 decimals", () => {
    expect(lineReturnAmount(0.375, 400, 1000, 0)).toBe(150);
    expect(lineReturnAmount(1.234, 120, 1000, 0)).toBe(148.08);
  });
  it("is 0 for nothing", () => {
    expect(lineReturnAmount(0, 100, 100, 0)).toBe(0);
    expect(lineReturnAmount(-1, 100, 100, 0)).toBe(0);
  });
});

describe("clampReturnQty", () => {
  it("stays within 0 … returnable", () => {
    expect(clampReturnQty(9, 3, false)).toBe(3);
    expect(clampReturnQty(-2, 3, false)).toBe(0);
    expect(clampReturnQty(Number.NaN, 3, false)).toBe(0);
  });
  it("whole numbers for pieces, 3 decimals for weighed", () => {
    expect(clampReturnQty(1.7, 3, false)).toBe(1);
    expect(clampReturnQty(1.2345, 3, true)).toBe(1.235);
  });
});

describe("lines", () => {
  const lines = [
    { id: "a", quantity: 3, returnedQuantity: 1, price: 100 },
    { id: "b", quantity: 2, returnedQuantity: 2, price: 50 },
    { id: "c", quantity: 1, price: 900, isPack: true },
  ];
  it("marks packs and fully returned lines", () => {
    expect(returnLineStates(lines)).toEqual([
      { id: "a", returnable: 2, disabled: null },
      { id: "b", returnable: 0, disabled: "done" },
      { id: "c", returnable: 1, disabled: "pack" },
    ]);
  });
  it("a fully returned line disappears from the choices", () => {
    expect(selectableLines(lines).map((l) => l.id)).toEqual(["a"]);
  });
  it("adds up the picked lines", () => {
    expect(returnValue(lines, { a: 2, b: 0 }, 500, 50)).toBe(180);
    expect(returnValue(lines, {}, 500, 50)).toBe(0);
  });
});

describe("refundSplit", () => {
  const credit = { totalAmount: 1000, discount: 0, paymentType: "CREDIT" as const, amountPaid: 300, hasCustomer: true };
  it("a cash sale is all cash back", () => {
    expect(refundSplit(200, { totalAmount: 500, discount: 0, paymentType: "CASH", amountPaid: 500, hasCustomer: false })).toEqual({ cash: 200, credit: 0 });
    expect(refundSplit(200, { totalAmount: 500, discount: 0, paymentType: "CARD", amountPaid: 500, hasCustomer: false })).toEqual({ cash: 200, credit: 0 });
  });
  it("a credit sale with a deposit removes the debt first", () => {
    // owed 700, deposit 300
    expect(refundSplit(200, credit)).toEqual({ cash: 0, credit: 200 });
    expect(refundSplit(700, credit)).toEqual({ cash: 0, credit: 700 });
    expect(refundSplit(900, credit)).toEqual({ cash: 200, credit: 700 });
    expect(refundSplit(1000, credit)).toEqual({ cash: 300, credit: 700 });
  });
  it("cash back never exceeds what was paid", () => {
    expect(refundSplit(2000, credit)).toEqual({ cash: 300, credit: 700 });
  });
  it("uses the net after the discount for what is owed", () => {
    expect(refundSplit(600, { ...credit, discount: 100 })).toEqual({ cash: 0, credit: 600 }); // owed 600
    expect(refundSplit(700, { ...credit, discount: 100 })).toEqual({ cash: 100, credit: 600 });
  });
  it("several returns on the same sale add up", () => {
    let prior = { cash: 0, credit: 0 };
    const rs: { refundCash: number; refundCredit: number }[] = [];
    for (const amount of [400, 400, 200]) {
      const s = refundSplit(amount, { ...credit, priorRefundCash: prior.cash, priorRefundCredit: prior.credit });
      rs.push({ refundCash: s.cash, refundCredit: s.credit });
      prior = priorRefunds(rs);
    }
    expect(rs).toEqual([
      { refundCash: 0, refundCredit: 400 },
      { refundCash: 100, refundCredit: 300 },
      { refundCash: 200, refundCredit: 0 },
    ]);
    expect(prior).toEqual({ cash: 300, credit: 700 });
  });
  it("a credit sale without a customer is cash only", () => {
    expect(refundSplit(100, { ...credit, hasCustomer: false })).toEqual({ cash: 100, credit: 0 });
  });
  it("is 0 for 0", () => {
    expect(refundSplit(0, credit)).toEqual({ cash: 0, credit: 0 });
  });
});

describe("netAfterReturns", () => {
  it("is total − discount − returned", () => {
    expect(netAfterReturns(1000, 100, 270)).toBe(630);
    expect(netAfterReturns(1000, 100, undefined)).toBe(900);
  });
});
