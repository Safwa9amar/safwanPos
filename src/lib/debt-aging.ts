/**
 * Debt aging.
 *
 * A customer's `balance` is a single running number: credit sales increment
 * it, payments and write-offs decrement it. It does not say WHICH sales are
 * still unpaid, so to know how old a debt is we allocate the balance back onto
 * the credit sales that created it.
 *
 * Payments are assumed to settle the oldest debt first (FIFO), which is how a
 * shopkeeper thinks about it: "you paid off the March tab, April is still
 * open". Equivalently, the outstanding balance is made up of the MOST RECENT
 * credit sales, so we walk them newest-first until the balance is used up.
 *
 * Any balance left over once every credit sale has been allocated — debt
 * carried over from before the app, or from data corrections — is reported as
 * an "opening" entry dated at the customer's creation.
 */

import { roundMoney } from "./money";

/** Credit term applied to sales that were recorded without a due date. */
export const DEFAULT_CREDIT_TERM_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export type AgingBucket = "current" | "days31to60" | "days61to90" | "over90";

export const AGING_BUCKETS: AgingBucket[] = [
  "current",
  "days31to60",
  "days61to90",
  "over90",
];

export interface CreditSaleForAging {
  id: string;
  saleDate: Date | string;
  dueDate: Date | string | null;
  totalAmount: number;
  discount: number;
  amountPaid: number;
}

export interface OutstandingEntry {
  /** Null for the opening balance that no credit sale accounts for. */
  saleId: string | null;
  date: Date;
  /** The due date recorded on the sale, or the default term from its date. */
  dueDate: Date;
  /** Whether `dueDate` was set explicitly at the till. */
  hasExplicitDueDate: boolean;
  /** The part of this sale that is still unpaid. */
  amount: number;
  ageDays: number;
  bucket: AgingBucket;
  overdue: boolean;
}

export interface CustomerDebtAging {
  outstanding: number;
  /** Oldest first. */
  entries: OutstandingEntry[];
  overdueAmount: number;
  /** Age of the oldest unpaid amount, or 0 when nothing is owed. */
  oldestAgeDays: number;
  /** Earliest due date among the unpaid amounts. */
  nextDueDate: Date | null;
  buckets: Record<AgingBucket, number>;
}

export function emptyBuckets(): Record<AgingBucket, number> {
  return { current: 0, days31to60: 0, days61to90: 0, over90: 0 };
}

export function bucketForAge(ageDays: number): AgingBucket {
  if (ageDays <= 30) return "current";
  if (ageDays <= 60) return "days31to60";
  if (ageDays <= 90) return "days61to90";
  return "over90";
}

/** Whole days elapsed from `from` to `now`, never negative. */
export function daysBetween(from: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - from.getTime()) / DAY_MS));
}

/**
 * A due date is a calendar day, so a debt due "today" is not overdue until the
 * whole day has passed.
 */
export function isOverdue(dueDate: Date, now: Date): boolean {
  return now.getTime() >= dueDate.getTime() + DAY_MS;
}

export function defaultDueDate(saleDate: Date): Date {
  return new Date(saleDate.getTime() + DEFAULT_CREDIT_TERM_DAYS * DAY_MS);
}

export function ageCustomerDebt(
  balance: number,
  creditSales: CreditSaleForAging[],
  openedAt: Date | string,
  now: Date = new Date()
): CustomerDebtAging {
  const outstanding = roundMoney(balance);
  const result: CustomerDebtAging = {
    outstanding: Math.max(0, outstanding),
    entries: [],
    overdueAmount: 0,
    oldestAgeDays: 0,
    nextDueDate: null,
    buckets: emptyBuckets(),
  };
  // A zero or negative balance (the customer is in credit) has nothing to age.
  if (outstanding <= 0) return result;

  const newestFirst = [...creditSales].sort(
    (a, b) => new Date(b.saleDate).getTime() - new Date(a.saleDate).getTime()
  );

  let remaining = outstanding;
  const entries: OutstandingEntry[] = [];

  const push = (
    saleId: string | null,
    date: Date,
    explicitDue: Date | null,
    amount: number
  ) => {
    const dueDate = explicitDue ?? defaultDueDate(date);
    const ageDays = daysBetween(date, now);
    entries.push({
      saleId,
      date,
      dueDate,
      hasExplicitDueDate: explicitDue !== null,
      amount,
      ageDays,
      bucket: bucketForAge(ageDays),
      overdue: isOverdue(dueDate, now),
    });
  };

  for (const sale of newestFirst) {
    if (remaining <= 0) break;
    const unpaid = roundMoney(sale.totalAmount - sale.discount - sale.amountPaid);
    if (unpaid <= 0) continue;
    const allocated = Math.min(unpaid, remaining);
    remaining = roundMoney(remaining - allocated);
    push(
      sale.id,
      new Date(sale.saleDate),
      sale.dueDate ? new Date(sale.dueDate) : null,
      allocated
    );
  }

  if (remaining > 0) {
    push(null, new Date(openedAt), null, remaining);
  }

  entries.sort((a, b) => a.date.getTime() - b.date.getTime());
  result.entries = entries;

  for (const entry of entries) {
    result.buckets[entry.bucket] = roundMoney(
      result.buckets[entry.bucket] + entry.amount
    );
    if (entry.overdue) {
      result.overdueAmount = roundMoney(result.overdueAmount + entry.amount);
    }
    if (!result.nextDueDate || entry.dueDate < result.nextDueDate) {
      result.nextDueDate = entry.dueDate;
    }
  }
  result.oldestAgeDays = entries[0]?.ageDays ?? 0;

  return result;
}

/**
 * Country calling code assumed for local numbers (leading `0`). The shop
 * trades in DZD, so local numbers are Algerian.
 */
export const DEFAULT_COUNTRY_CODE = "213";

/**
 * Normalises a phone number to the digits-only international form that
 * `https://wa.me/<number>` expects, or null when it cannot be one.
 */
export function toInternationalPhone(
  phone: string | null | undefined,
  countryCode: string = DEFAULT_COUNTRY_CODE
): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  let digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+")) {
    // Already international.
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    digits = countryCode + digits.slice(1);
  }
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

/**
 * Parses a `YYYY-MM-DD` value from a date input into a Date at midnight UTC,
 * so the stored day does not shift with the server's time zone.
 */
export function parseDueDateInput(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  return Number.isNaN(date.getTime()) ||
    date.getUTCMonth() !== +match[2] - 1
    ? null
    : date;
}

/** The `YYYY-MM-DD` form of a date, for a date input's value. */
export function toDateInputValue(date: Date): string {
  return date.toISOString().slice(0, 10);
}
