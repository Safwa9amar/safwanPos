/**
 * Money helpers.
 *
 * Every monetary column in this schema is a `Float` (MySQL `DOUBLE`), so
 * arithmetic is binary-inexact: `0.1 * 3` is `0.30000000000000004`, and those
 * residues accumulate in running balances that are mutated with
 * `increment`/`decrement` rather than recomputed. Rounding every computed
 * amount at the boundary keeps the error from compounding.
 *
 * The durable fix is to store minor units as integers, or to migrate the
 * columns to `Decimal @db.Decimal(12, 2)`. That needs a database migration and
 * a backfill, so it is deliberately out of scope here; see README.
 */

/** Number of decimal places money is kept to. */
export const MONEY_SCALE = 2;

const FACTOR = 10 ** MONEY_SCALE;

/**
 * Rounds a monetary amount to 2 decimal places.
 *
 * Uses the epsilon-nudged form so that values already sitting just below a
 * half-cent boundary (`1.005` stored as `1.00499999999999989`) round the way a
 * person reading the receipt expects.
 */
export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round((amount + Number.EPSILON) * FACTOR) / FACTOR;
}

/** Sums monetary amounts, rounding once at the end. */
export function sumMoney(amounts: number[]): number {
  return roundMoney(amounts.reduce((total, amount) => total + amount, 0));
}

/**
 * Coerces an untrusted numeric input to a non-negative money amount.
 * Returns `fallback` for `NaN`, `Infinity`, `null`, `undefined` or negatives.
 */
export function toMoney(value: unknown, fallback = 0): number {
  const parsed = typeof value === "string" ? Number.parseFloat(value) : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return roundMoney(parsed);
}

/** True when two monetary amounts are equal to the cent. */
export function moneyEquals(a: number, b: number): boolean {
  return Math.abs(roundMoney(a) - roundMoney(b)) < 1 / (FACTOR * 2);
}

/** True when an amount is zero to the cent, tolerating float residue. */
export function isZeroMoney(amount: number): boolean {
  return moneyEquals(amount, 0);
}

// ---------------------------------------------------------------------------
// Display. DZD is shown as "Da" (Arabic: "دج"), locale-aware — mirrors
// `formatMoney` in the Blink app (`~/blink/utils/locale.ts`).
// ---------------------------------------------------------------------------

/** App language ("en" | "fr" | "ar") → BCP-47 tag for Intl formatting. */
const LOCALE_TAGS: Record<string, string> = {
  en: "en-US",
  fr: "fr-FR",
  ar: "ar-DZ",
};

export function toLocaleTag(language: string | undefined): string {
  return LOCALE_TAGS[(language ?? "en").split("-")[0]] ?? "en-US";
}

/** Currency label for the language: "Da" (en/fr), "دج" (ar). */
export function currencyLabel(language?: string): string {
  return (language ?? "en").split("-")[0] === "ar" ? "دج" : "Da";
}

/**
 * A negative number kept left-to-right inside right-to-left text, so Arabic
 * shows "-591 دج" and not "591-". Other values are returned unchanged.
 */
export function bidiNumber(value: number | string): string {
  const text = String(value);
  return text.startsWith("-") ? `\u2066${text}\u2069` : text;
}

/** A number in the language's digits and separators ("1 250,5" in French). */
export function formatNumber(
  value: number,
  language?: string,
  options?: Intl.NumberFormatOptions
): string {
  const n = Number.isFinite(value) ? value : 0;
  return bidiNumber(new Intl.NumberFormat(toLocaleTag(language), options).format(n));
}

/** Money as the amount followed by the currency label: "1 250,00 Da". */
export function formatMoney(
  amount: number,
  language?: string,
  decimals = MONEY_SCALE
): string {
  const text = formatNumber(amount, language, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${text} ${currencyLabel(language)}`;
}
