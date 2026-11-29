/**
 * Pure pricing helpers shared by the inventory pricing panel and the library
 * bulk-add sheet. They mirror blink-server's `decidePriceSuggestion`
 * (`src/lib/product-review.ts`): a suggested online price within ±20 % of
 * Blink's reference price applies at once, anything further waits for review.
 */

export const PRICE_TOLERANCE = 0.2;

export const PRICE_CHANGE_SOURCES = ["created", "merchant", "staff", "library", "system", "baseline"] as const;
export type PriceChangeSource = (typeof PRICE_CHANGE_SOURCES)[number];

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The reference a suggestion is judged against: Blink's price, else the current online price. */
export function referencePrice(blinkPrice: number | null | undefined, onlinePrice: number): number {
  const blink = Number(blinkPrice) || 0;
  return blink || Number(onlinePrice) || 0;
}

/** The band a price may sit in and still apply immediately; null without any reference. */
export function autoAcceptRange(reference: number, tolerance = PRICE_TOLERANCE): { min: number; max: number } | null {
  if (!(reference > 0)) return null;
  return { min: cents(reference * (1 - tolerance)), max: cents(reference * (1 + tolerance)) };
}

export type PriceDecision = "applies" | "review";

/** Whether a proposed online price applies right away or goes to Blink's review. */
export function decidePrice(reference: number, proposed: number, tolerance = PRICE_TOLERANCE): PriceDecision {
  if (!(reference > 0)) return "applies";
  return proposed >= reference * (1 - tolerance) && proposed <= reference * (1 + tolerance) ? "applies" : "review";
}

// ─── Price history ───────────────────────────────────────────────────
export interface ApiPriceChange {
  id: string;
  old_price: number | null;
  new_price: number;
  old_blink_price: number | null;
  new_blink_price: number;
  source: PriceChangeSource;
  changed_at: string;
}

export interface PriceChange {
  id: string;
  /** Null for a product's first row. */
  oldPrice: number | null;
  newPrice: number;
  /** Blink reference price, only when it changed in this row. */
  blink: { oldPrice: number | null; newPrice: number } | null;
  source: PriceChangeSource;
  changedAt: Date;
}

export function toPriceChange(c: ApiPriceChange): PriceChange {
  return {
    id: c.id,
    oldPrice: c.old_price,
    newPrice: c.new_price,
    blink: c.old_blink_price !== c.new_blink_price ? { oldPrice: c.old_blink_price, newPrice: c.new_blink_price } : null,
    source: (PRICE_CHANGE_SOURCES as readonly string[]).includes(c.source) ? c.source : "system",
    changedAt: new Date(c.changed_at),
  };
}
