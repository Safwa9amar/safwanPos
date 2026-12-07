import { describe, expect, it } from "vitest";

import {
  DENOMINATIONS,
  cashDifference,
  denominationsTotal,
  differenceTone,
  expectedCash,
  parseAmount,
  refundCashOf,
  summarizeSession,
  type DrawerSale,
} from "../cash-session";

const OPEN = "2026-12-07T08:00:00.000Z";
const sale = (over: Partial<DrawerSale>): DrawerSale => ({ at: "2026-12-07T09:00:00.000Z", paymentType: "CASH", total: 100, amountPaid: 100, cancelledAt: null, refundCash: 0, ...over });

describe("summarizeSession", () => {
  it("an empty session holds only its opening float", () => {
    const s = summarizeSession({ openedAt: OPEN, openingFloat: 5000, sales: [], payments: [], movements: [] });
    expect(s).toEqual({
      opening_float: 5000,
      cash_sales: 0,
      cash_sales_count: 0,
      credit_deposits: 0,
      debt_payments: 0,
      cash_in: 0,
      cash_out: 0,
      refunds_cash: 0,
      card_sales: 0,
      credit_sales: 0,
      sales_count: 0,
      expected_cash: 5000,
    });
  });

  it("a mixed day: cash, card, credit with a deposit, a cancelled cash sale, a debt payment, cash in and out", () => {
    const s = summarizeSession({
      openedAt: OPEN,
      openingFloat: 5000,
      sales: [
        sale({ total: 1200.5, amountPaid: 1200.5 }),
        sale({ total: 300, amountPaid: 300, at: "2026-12-07T10:00:00.000Z" }),
        sale({ paymentType: "CARD", total: 800, amountPaid: 800 }),
        sale({ paymentType: "CREDIT", total: 2000, amountPaid: 500 }),
        // sold earlier (yesterday), cancelled during the session: 700 goes back to the customer
        sale({ at: "2026-12-06T16:00:00.000Z", total: 700, amountPaid: 700, cancelledAt: "2026-12-07T11:00:00.000Z", refundCash: 700 }),
        // sold AND cancelled in the session: nothing moved in the end
        sale({ total: 90, amountPaid: 90, cancelledAt: "2026-12-07T09:30:00.000Z", refundCash: 90 }),
      ],
      payments: [{ at: "2026-12-07T12:00:00.000Z", amount: 400 }],
      movements: [
        { kind: "in", amount: 1000 },
        { kind: "out", amount: 250.25 },
        { kind: "out", amount: 100 },
      ],
    });
    expect(s).toMatchObject({
      opening_float: 5000,
      cash_sales: 1500.5,
      cash_sales_count: 2,
      credit_deposits: 500,
      debt_payments: 400,
      cash_in: 1000,
      cash_out: 350.25,
      refunds_cash: 700,
      card_sales: 800,
      credit_sales: 2000,
      sales_count: 4,
    });
    // 5000 + 1500.5 + 500 + 400 + 1000 - 350.25 - 700
    expect(s.expected_cash).toBe(7350.25);
  });

  it("cash handed back for returned items during the session comes out of the drawer", () => {
    const s = summarizeSession({
      openedAt: OPEN,
      openingFloat: 1000,
      sales: [sale({ total: 300, amountPaid: 300 })],
      payments: [],
      movements: [],
      returnRefunds: [
        { at: "2026-12-07T10:00:00.000Z", amount: 120 },
        { at: "2026-12-06T10:00:00.000Z", amount: 50 }, // before the drawer opened: not this session's
      ],
    });
    expect(s.cash_sales).toBe(300);
    expect(s.refunds_cash).toBe(120);
    expect(s.expected_cash).toBe(1180);
  });

  it("leaves out sales and payments from before the drawer opened", () => {
    const s = summarizeSession({
      openedAt: OPEN,
      openingFloat: 0,
      sales: [sale({ at: "2026-12-07T07:59:59.999Z" }), sale({ at: "2026-12-07T08:00:00.000Z", total: 40, amountPaid: 40 })],
      payments: [{ at: "2026-12-06T20:00:00.000Z", amount: 999 }],
      movements: [],
    });
    expect(s.cash_sales).toBe(40);
    expect(s.sales_count).toBe(1);
    expect(s.debt_payments).toBe(0);
  });

  it("a cancel made BEFORE the drawer opened does not come out of it", () => {
    const s = summarizeSession({
      openedAt: OPEN,
      openingFloat: 100,
      sales: [sale({ at: "2026-12-06T10:00:00.000Z", cancelledAt: "2026-12-06T11:00:00.000Z", refundCash: 100 })],
      payments: [],
      movements: [],
    });
    expect(s.refunds_cash).toBe(0);
    expect(s.expected_cash).toBe(100);
  });

  it("stops at `until` when given (a session reprinted after it closed)", () => {
    const s = summarizeSession({
      openedAt: OPEN,
      openingFloat: 0,
      until: "2026-12-07T09:30:00.000Z",
      sales: [sale({ total: 10, amountPaid: 10 }), sale({ at: "2026-12-07T10:00:00.000Z", total: 20, amountPaid: 20 })],
      payments: [],
      movements: [],
    });
    expect(s.cash_sales).toBe(10);
  });

  it("a card sale puts nothing in the drawer, a credit sale with no deposit neither", () => {
    const s = summarizeSession({
      openedAt: OPEN,
      openingFloat: 0,
      sales: [sale({ paymentType: "CARD", total: 500, amountPaid: 500 }), sale({ paymentType: "CREDIT", total: 300, amountPaid: 0 })],
      payments: [],
      movements: [],
    });
    expect(s.expected_cash).toBe(0);
    expect(s.sales_count).toBe(2);
  });

  it("expected cash can be negative and rounds to the cent", () => {
    const s = summarizeSession({ openedAt: OPEN, openingFloat: 0, sales: [], payments: [], movements: [{ kind: "out", amount: 10.005 }, { kind: "out", amount: 0.1 }, { kind: "out", amount: 0.2 }] });
    expect(s.expected_cash).toBeLessThan(0);
    expect(s.expected_cash).toBe(-10.31);
  });

  it("accepts Date objects", () => {
    const s = summarizeSession({ openedAt: new Date(OPEN), openingFloat: 1, sales: [sale({ at: new Date("2026-12-07T09:00:00Z"), total: 2, amountPaid: 2 })], payments: [], movements: [] });
    expect(s.expected_cash).toBe(3);
  });
});

describe("refundCashOf", () => {
  it("cash: the whole total; card: none", () => {
    expect(refundCashOf({ paymentType: "CASH", total: 250, amountPaid: 300, debt: 0 })).toBe(250);
    expect(refundCashOf({ paymentType: "CARD", total: 250, amountPaid: 250, debt: 0 })).toBe(0);
  });
  it("credit: the deposit, plus what the customer already paid of the debt (the balance could not take it all off)", () => {
    expect(refundCashOf({ paymentType: "CREDIT", total: 1000, amountPaid: 200, debt: 800, balanceReduced: 800 })).toBe(200);
    expect(refundCashOf({ paymentType: "CREDIT", total: 1000, amountPaid: 200, debt: 800, balanceReduced: 300 })).toBe(700);
    expect(refundCashOf({ paymentType: "CREDIT", total: 1000, amountPaid: 200, debt: 800 })).toBe(200);
  });
});

describe("expected, difference, tone", () => {
  it("states the formula", () => {
    expect(expectedCash({ opening_float: 10, cash_sales: 20, credit_deposits: 5, debt_payments: 3, cash_in: 2, cash_out: 4, refunds_cash: 1 })).toBe(35);
  });
  it("difference = counted - expected, coloured by sign", () => {
    expect(cashDifference(1010, 1000)).toBe(10);
    expect(cashDifference(990.5, 1000)).toBe(-9.5);
    expect(differenceTone(0)).toBe("ok");
    expect(differenceTone(0.004)).toBe("ok");
    expect(differenceTone(10)).toBe("surplus");
    expect(differenceTone(-10)).toBe("shortage");
  });
});

describe("denominations", () => {
  it("lists notes 2000, 1000, 500, 200 and coins 200, 100, 50, 20, 10, 5", () => {
    expect(DENOMINATIONS.filter((d) => d.kind === "note").map((d) => d.value)).toEqual([2000, 1000, 500, 200]);
    expect(DENOMINATIONS.filter((d) => d.kind === "coin").map((d) => d.value)).toEqual([200, 100, 50, 20, 10, 5]);
    expect(new Set(DENOMINATIONS.map((d) => d.key)).size).toBe(DENOMINATIONS.length);
  });
  it("adds up the counts, ignoring junk", () => {
    expect(denominationsTotal({ n2000: 3, n200: 1, c200: 2, c5: 4 })).toBe(6000 + 200 + 400 + 20);
    expect(denominationsTotal({ n2000: -2, n1000: "x", n500: "2", c100: 1.9 })).toBe(1000 + 100);
    expect(denominationsTotal({})).toBe(0);
  });
});

describe("parseAmount", () => {
  it("reads a typed amount", () => {
    expect(parseAmount("1 500,5")).toBe(1500.5);
    expect(parseAmount("1500.25")).toBe(1500.25);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount(12)).toBe(12);
  });
});
