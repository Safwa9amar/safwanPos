import { roundMoney } from "@/lib/money";
import type { PaymentType } from "@/lib/blink/types/sales";

/** The part of a local sale the "sold on this PC today" figures need (a `LocalSale` fits). */
export interface TodaySale {
  id: string;
  saleDate: Date;
  totalAmount: number;
  discount: number;
  paymentType: PaymentType;
  items: { quantity: number }[];
  cancellation: unknown | null;
}

export interface PaymentTotals {
  count: number;
  total: number;
}
export interface SoldToday {
  count: number;
  items: number;
  /** Revenue, net of each sale's discount. */
  total: number;
  byPayment: Record<PaymentType, PaymentTotals>;
}

/** Midnight at the start of the PC's local calendar day. */
export function startOfLocalDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * What this PC sold during the PC's local calendar day. Cancelled sales and sales whose operation Blink refused
 * (`refusedIds`) are left out. Day edges use local calendar dates, so a 23 h / 25 h clock-change day is right.
 */
export function soldToday(sales: TodaySale[], now: Date, opts: { refusedIds?: ReadonlySet<string> } = {}): SoldToday {
  const start = startOfLocalDay(now).getTime();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const by: Record<PaymentType, PaymentTotals> = { CASH: { count: 0, total: 0 }, CARD: { count: 0, total: 0 }, CREDIT: { count: 0, total: 0 } };
  let count = 0;
  let items = 0;
  let total = 0;
  for (const s of sales) {
    const at = new Date(s.saleDate).getTime();
    if (Number.isNaN(at) || at < start || at >= end) continue;
    if (s.cancellation || opts.refusedIds?.has(s.id)) continue;
    const net = s.totalAmount - s.discount;
    count++;
    total += net;
    for (const i of s.items) items += i.quantity;
    const bucket = by[s.paymentType] ?? (by[s.paymentType] = { count: 0, total: 0 });
    bucket.count++;
    bucket.total += net;
  }
  for (const k of Object.keys(by) as PaymentType[]) by[k].total = roundMoney(by[k].total);
  return { count, items: Math.round(items * 1000) / 1000, total: roundMoney(total), byPayment: by };
}
