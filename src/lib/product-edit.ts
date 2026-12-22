/** Pure presentation decisions for the edit-product sheet (badges, range bar, error → tab). */

import { z } from "zod";

/**
 * The form's stock rule. A new product's opening stock may not be negative. An edit has no stock field and never
 * sends stock (it moves through the stock tab), and a product sold below zero (-8) would otherwise fail a check
 * the person cannot see or fix: Save would do nothing.
 */
export function formStockSchema(editing: boolean) {
  return editing ? z.coerce.number() : z.coerce.number().min(0, "inventory.edit.err.stock");
}

export type EditTab = "details" | "stock" | "history";

/** Where the allowed range sits on the bar, in % of its width (the rest is the "will be reviewed" margin). */
export const RANGE_ZONE = { start: 22, end: 78 } as const;
const MARKER_EDGE = 2;

export interface RangeMarker {
  /** Position from the left, 2..100-2. */
  pct: number;
  /** The price applies at once (inside the allowed range). */
  inside: boolean;
}

/** The marker of `price` on the range bar; null when there is no range or no price to show. */
export function rangeMarker(range: { min: number; max: number } | null, price: number): RangeMarker | null {
  if (!range || !(price > 0) || !(range.max > range.min)) return null;
  const raw = RANGE_ZONE.start + ((price - range.min) / (range.max - range.min)) * (RANGE_ZONE.end - RANGE_ZONE.start);
  return {
    pct: Math.min(100 - MARKER_EDGE, Math.max(MARKER_EDGE, raw)),
    inside: price >= range.min && price <= range.max,
  };
}

export type OnlineState = "visible" | "unpriced" | "review" | "rejected";

/** What the "on Blink" badge says about a product. */
export function onlineState(reviewStatus: "approved" | "pending" | "rejected", onlinePrice: number): OnlineState {
  if (reviewStatus === "pending") return "review";
  if (reviewStatus === "rejected") return "rejected";
  return Number(onlinePrice) > 0 ? "visible" : "unpriced";
}

/** Red stock badge: nothing left (or negative), or at / under the low-stock alert (0 = alert off). */
export function stockIsLow(stock: number, minStock: number): boolean {
  return stock <= 0 || (minStock > 0 && stock <= minStock);
}

/** How many units were sold past zero (0 when stock is not negative). */
export function oversoldCount(stock: number, owed: number): number {
  if (owed > 0) return owed;
  return stock < 0 ? Math.abs(stock) : 0;
}

/** "No buy price": no cost on record, or some units of the stock have none. */
export function lacksBuyPrice(avgCost: number | null, lastCost: number | null, unknownCostQty: number): boolean {
  return unknownCostQty > 0 || (avgCost == null && lastCost == null);
}

const STOCK_TAB_FIELDS = new Set(["minStock"]);

/** The tab a form field lives in, so a validation error can bring it into view. */
export function fieldTab(field: string): EditTab {
  return STOCK_TAB_FIELDS.has(field) ? "stock" : "details";
}
