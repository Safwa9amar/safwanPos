import { roundMoney } from "@/lib/money";

/**
 * The cash drawer: the maths of a session (opening float, cash taken, cash in / out, refunds, what should be in the drawer)
 * and the small helpers around it. Pure, so the till, the history page, the print template and the tests agree.
 */

export const CASH_REASONS = ["change", "supplier", "expense", "bank", "owner", "other"] as const;
export type CashReason = (typeof CASH_REASONS)[number];
export type CashMovementKind = "in" | "out";

/** The summary the till computes at closing and sends to the server (stored as sent). All numbers are >= 0 except `expected_cash`. */
export interface CashSummary {
  opening_float: number;
  cash_sales: number;
  cash_sales_count: number;
  /** The deposit paid at the till on a credit sale. */
  credit_deposits: number;
  /** Customer debt payments taken during the session. */
  debt_payments: number;
  cash_in: number;
  cash_out: number;
  /** Cash handed back for sales cancelled during the session (sold before it opened). */
  refunds_cash: number;
  card_sales: number;
  /** The value of the credit sales (the part paid at once is in `credit_deposits`). */
  credit_sales: number;
  sales_count: number;
  expected_cash: number;
}

/** A session as the server stores it (snake_case = wire). */
export interface CashSession {
  id: string;
  device_id: string | null;
  /** The till's name and number, when the server adds them to a session of the history. */
  device_name?: string | null;
  device_code?: number | null;
  opened_at: string;
  opened_by_staff_id?: string | null;
  opened_by_name?: string | null;
  opening_float: number;
  open_note?: string | null;
  closed_at?: string | null;
  closed_by_staff_id?: string | null;
  closed_by_name?: string | null;
  counted_cash?: number | null;
  expected_cash?: number | null;
  difference?: number | null;
  summary?: CashSummary | null;
  close_note?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface CashMovement {
  id: string;
  session_id: string;
  kind: CashMovementKind;
  amount: number;
  reason: CashReason;
  note?: string | null;
  staff_id?: string | null;
  staff_name?: string | null;
  created_at: string;
}

/** A row of the history list: the session plus its movement totals. */
export type CashSessionRow = CashSession & { cash_in?: number; cash_out?: number };

/** One sale of this till, reduced to what the drawer needs. `total` is the sale total AFTER the whole-sale discount. */
export interface DrawerSale {
  at: string | Date;
  paymentType: "CASH" | "CARD" | "CREDIT";
  total: number;
  /** What was paid at the till (the deposit of a credit sale). */
  amountPaid: number;
  /** Set when the sale was cancelled. */
  cancelledAt: string | Date | null;
  /** Cash handed back by that cancel (only meaningful when cancelled). */
  refundCash: number;
}
export interface DrawerPayment {
  at: string | Date;
  amount: number;
}
export interface DrawerMovement {
  kind: CashMovementKind;
  amount: number;
}

export interface SummaryInput {
  openedAt: string | Date;
  openingFloat: number;
  sales: readonly DrawerSale[];
  /** Debt payments (kind "payment", not voided). */
  payments: readonly DrawerPayment[];
  movements: readonly DrawerMovement[];
  /** Cash handed back for items returned at this till during the session (partial returns, whichever till made the sale). */
  returnRefunds?: readonly DrawerPayment[];
  /** Only things up to this moment count (default: everything after `openedAt`). */
  until?: string | Date | null;
}

const ms = (v: string | Date): number => (v instanceof Date ? v.getTime() : Date.parse(v));
const money = (n: number): number => roundMoney(Number.isFinite(n) ? n : 0);
const pos = (n: number): number => Math.max(0, money(n));

/**
 * What the drawer should hold, from this till's data since the drawer was opened.
 *
 * - A sale made in the session and not cancelled counts by how it was paid: cash = its total, card = its total (no cash), credit = the
 *   deposit paid at the till counts as cash, the rest is debt.
 * - A sale cancelled in the session that was ALSO made in the session cancels itself out: it is left out of both sides.
 * - A sale made BEFORE the drawer opened and cancelled during the session hands cash back: `refunds_cash`.
 * - Items returned at this till during the session (a partial return) hand cash back too: `refunds_cash`.
 * - Debt payments taken during the session are cash in.
 */
export function summarizeSession(input: SummaryInput): CashSummary {
  const from = ms(input.openedAt);
  const until = input.until ? ms(input.until) : Number.POSITIVE_INFINITY;
  const within = (v: string | Date): boolean => {
    const t = ms(v);
    return Number.isFinite(t) && t >= from && t <= until;
  };

  let cashSales = 0;
  let cashSalesCount = 0;
  let creditDeposits = 0;
  let cardSales = 0;
  let creditSales = 0;
  let salesCount = 0;
  let refunds = 0;

  for (const s of input.sales) {
    const soldInSession = within(s.at);
    if (s.cancelledAt) {
      if (!soldInSession && within(s.cancelledAt)) refunds += Math.max(0, s.refundCash);
      continue;
    }
    if (!soldInSession) continue;
    salesCount++;
    if (s.paymentType === "CASH") {
      cashSales += s.total;
      cashSalesCount++;
    } else if (s.paymentType === "CARD") {
      cardSales += s.total;
    } else {
      creditSales += s.total;
      creditDeposits += Math.min(Math.max(0, s.amountPaid), Math.max(0, s.total));
    }
  }

  for (const r of input.returnRefunds ?? []) if (within(r.at)) refunds += Math.max(0, r.amount);

  const debtPayments = input.payments.filter((p) => within(p.at)).reduce((sum, p) => sum + Math.max(0, p.amount), 0);
  const cashIn = input.movements.filter((m) => m.kind === "in").reduce((sum, m) => sum + m.amount, 0);
  const cashOut = input.movements.filter((m) => m.kind === "out").reduce((sum, m) => sum + m.amount, 0);

  const opening = pos(input.openingFloat);
  const out: CashSummary = {
    opening_float: opening,
    cash_sales: pos(cashSales),
    cash_sales_count: cashSalesCount,
    credit_deposits: pos(creditDeposits),
    debt_payments: pos(debtPayments),
    cash_in: pos(cashIn),
    cash_out: pos(cashOut),
    refunds_cash: pos(refunds),
    card_sales: pos(cardSales),
    credit_sales: pos(creditSales),
    sales_count: salesCount,
    expected_cash: 0,
  };
  out.expected_cash = expectedCash(out);
  return out;
}

/** The formula the server also states: float + cash sales + deposits + debt payments + cash in - cash out - refunds. May be negative. */
export function expectedCash(s: Pick<CashSummary, "opening_float" | "cash_sales" | "credit_deposits" | "debt_payments" | "cash_in" | "cash_out" | "refunds_cash">): number {
  return money(s.opening_float + s.cash_sales + s.credit_deposits + s.debt_payments + s.cash_in - s.cash_out - s.refunds_cash);
}

/** counted - expected: positive = surplus, negative = shortage. */
export const cashDifference = (counted: number, expected: number): number => money(counted - expected);

export type DifferenceTone = "ok" | "surplus" | "shortage";
export const differenceTone = (difference: number): DifferenceTone => (money(difference) === 0 ? "ok" : difference > 0 ? "surplus" : "shortage");

/** The cash a till sale paid for a CANCELLED sale is handed back; a credit sale also gives back what the customer had already paid of its debt. */
export function refundCashOf(sale: { paymentType: "CASH" | "CARD" | "CREDIT"; total: number; amountPaid: number; debt: number; balanceReduced?: number | null }): number {
  if (sale.paymentType === "CARD") return 0;
  if (sale.paymentType === "CASH") return pos(sale.total);
  const reduced = sale.balanceReduced ?? sale.debt;
  return pos(sale.amountPaid + Math.max(0, sale.debt - reduced));
}

// ─── Counting the drawer: notes and coins ───

export interface Denomination {
  /** Unique key (a 200 note and a 200 coin both exist). */
  key: string;
  value: number;
  kind: "note" | "coin";
}
export const DENOMINATIONS: readonly Denomination[] = [
  ...[2000, 1000, 500, 200].map((value): Denomination => ({ key: `n${value}`, value, kind: "note" })),
  ...[200, 100, 50, 20, 10, 5].map((value): Denomination => ({ key: `c${value}`, value, kind: "coin" })),
];

/** The cash those counts make: `{ n2000: 3, c50: 4 }` = 6200. Junk and negative counts are ignored. */
export function denominationsTotal(counts: Readonly<Record<string, number | string | undefined>>): number {
  let total = 0;
  for (const d of DENOMINATIONS) {
    const n = Math.floor(Number(counts[d.key]));
    if (Number.isFinite(n) && n > 0) total += n * d.value;
  }
  return money(total);
}

/** A money field typed by hand: "1 500,5" / "1500.5" -> 1500.5; empty or junk -> null. */
export function parseAmount(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? money(raw) : null;
  const n = Number(raw.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? money(n) : null;
}
