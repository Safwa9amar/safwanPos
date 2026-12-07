import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import type { CashSession } from "@/lib/cash-session";
import { clearDrawerState, getDrawerState, setDrawerState, summaryFromDb, toDrawerSale } from "@/lib/offline/cash-drawer";
import { PosLocalDb } from "@/lib/offline/db";
import type { LocalSale } from "@/lib/offline/types";

let n = 0;
let db: PosLocalDb;
const session: CashSession = { id: "sess-1", device_id: "dev-1", opened_at: "2026-12-07T08:00:00.000Z", opening_float: 1000 };

const sale = (over: Partial<LocalSale>): LocalSale =>
  ({ id: "s", receiptNo: "R", totalAmount: 100, discount: 0, paymentType: "CASH", saleDate: new Date("2026-12-07T09:00:00.000Z"), amountPaid: 100, debt: 0, cancellation: null, items: [], ...over }) as unknown as LocalSale;

beforeEach(() => {
  db = new PosLocalDb(`cash-drawer-${++n}`);
});

describe("the drawer state on this PC", () => {
  it("is kept per till and forgotten when cleared", async () => {
    expect(await getDrawerState(db, "dev-1")).toBeNull();
    await setDrawerState(db, "dev-1", { session, movements: [] });
    expect((await getDrawerState(db, "dev-1"))?.session.id).toBe("sess-1");
    expect(await getDrawerState(db, "dev-2")).toBeNull();
    await clearDrawerState(db, "dev-1");
    expect(await getDrawerState(db, "dev-1")).toBeNull();
  });
});

describe("toDrawerSale", () => {
  it("uses the total after the whole-sale discount and the cash a cancel hands back", () => {
    const s = toDrawerSale(sale({ totalAmount: 120, discount: 20, cancellation: { at: new Date("2026-12-07T10:00:00Z"), reason: "mistake", note: null, byName: "x" } }));
    expect(s.total).toBe(100);
    expect(s.refundCash).toBe(100);
    expect(s.cancelledAt).toEqual(new Date("2026-12-07T10:00:00Z"));
  });
});

describe("summaryFromDb", () => {
  it("adds up this till's sales, the debt payments and the session's cash in / out since it opened", async () => {
    await db.sales.bulkPut([
      sale({ id: "a", totalAmount: 200, amountPaid: 200 }),
      sale({ id: "b", paymentType: "CARD", totalAmount: 50, amountPaid: 50 }),
      sale({ id: "c", paymentType: "CREDIT", totalAmount: 300, amountPaid: 100, debt: 200, customerId: "c1" }),
      // yesterday's sale, cancelled during the session: its 80 goes back
      sale({ id: "d", totalAmount: 80, amountPaid: 80, saleDate: new Date("2026-12-06T15:00:00Z"), cancellation: { at: new Date("2026-12-07T11:00:00Z"), reason: "mistake", note: null, byName: "x" } }),
      // before the drawer opened, not cancelled: not in this session
      sale({ id: "e", totalAmount: 999, amountPaid: 999, saleDate: new Date("2026-12-07T07:00:00Z") }),
    ]);
    await db.customerPayments.bulkPut([
      { id: "p1", customer_id: "c1", amount: 60, payment_date: "2026-12-07T12:00:00.000Z", notes: null, kind: "payment", voided_at: null, void_reason: null, recorded_by: null, voided_by: null, updated_at: "u" },
      { id: "p2", customer_id: "c1", amount: 500, payment_date: "2026-12-07T12:30:00.000Z", notes: null, kind: "write_off", voided_at: null, void_reason: null, recorded_by: null, voided_by: null, updated_at: "u" },
      { id: "p3", customer_id: "c1", amount: 40, payment_date: "2026-12-07T13:00:00.000Z", notes: null, kind: "payment", voided_at: "2026-12-07T13:05:00.000Z", void_reason: "x", recorded_by: null, voided_by: null, updated_at: "u" },
      { id: "p4", customer_id: "c1", amount: 25, payment_date: "2026-12-06T13:00:00.000Z", notes: null, kind: "payment", voided_at: null, void_reason: null, recorded_by: null, voided_by: null, updated_at: "u" },
    ]);
    const state = { session, movements: [{ id: "m1", session_id: "sess-1", kind: "in" as const, amount: 30, reason: "change" as const, created_at: "2026-12-07T09:30:00Z" }, { id: "m2", session_id: "sess-1", kind: "out" as const, amount: 10, reason: "expense" as const, created_at: "2026-12-07T09:40:00Z" }] };
    const s = await summaryFromDb(db, state, new Date("2026-12-07T18:00:00Z"));
    expect(s).toMatchObject({ cash_sales: 200, credit_deposits: 100, card_sales: 50, credit_sales: 300, debt_payments: 60, cash_in: 30, cash_out: 10, refunds_cash: 80, sales_count: 3 });
    // 1000 + 200 + 100 + 60 + 30 - 10 - 80
    expect(s.expected_cash).toBe(1300);
  });
});
