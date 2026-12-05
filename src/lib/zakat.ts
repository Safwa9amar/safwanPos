// Client-side mirror of blink-server's zakat maths, for the live preview only.
// The server recomputes everything when an assessment is saved.
import { roundMoney } from "@/lib/money";
import type { ZakatCalendar } from "@/lib/blink/types/zakat";

export interface ZakatCalcInput {
  inventory: number;
  cash: number;
  wallet: number;
  receivables: number;
  otherAssets: number;
  debts: number;
  goldPrice: number;
  nisabGrams: number;
  rate: number;
}

export interface ZakatCalcResult {
  zakatable: number;
  net: number;
  nisab: number;
  reached: boolean;
  due: number;
}

export function rateFor(calendar: ZakatCalendar, rates: { hijri: number; gregorian: number }): number {
  return calendar === "hijri" ? rates.hijri : rates.gregorian;
}

export function computeZakat(i: ZakatCalcInput): ZakatCalcResult {
  const zakatable = roundMoney(i.inventory + i.cash + i.wallet + i.receivables + i.otherAssets);
  const net = roundMoney(Math.max(0, zakatable - i.debts));
  const nisab = roundMoney(i.goldPrice * i.nisabGrams);
  const reached = nisab > 0 && net >= nisab;
  return { zakatable, net, nisab, reached, due: reached ? roundMoney(net * i.rate) : 0 };
}

/** Date-only strings ("YYYY-MM-DD") parsed at local noon so no timezone shifts the day. */
export function parseDay(day: string): Date {
  return new Date(`${day.slice(0, 10)}T12:00:00`);
}

export function formatGregorian(day: string, localeTag: string): string {
  return new Intl.DateTimeFormat(localeTag, { day: "numeric", month: "long", year: "numeric" }).format(parseDay(day));
}

export function formatHijri(day: string, localeTag: string): string {
  try {
    return new Intl.DateTimeFormat(`${localeTag}-u-ca-islamic-umalqura`, {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(parseDay(day));
  } catch {
    return "";
  }
}

export function yearShare(paid: number, due: number): number {
  if (due <= 0) return 0;
  return Math.min(100, Math.round((paid / due) * 100));
}
