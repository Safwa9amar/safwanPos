// What the Products page counts and filters on. Pure, so the tiles, the chips and the table agree and it is unit-tested.
// The low / out rule itself lives in `@/app/inventory/stock-level` and is reused, never re-derived.
import { differenceInDays } from "date-fns";
import { getStockLevel } from "@/app/inventory/stock-level";

export type ProductFilter = "all" | "low" | "out" | "no_cost" | "expiring" | "off_blink";

/** The product fields the overview reads. */
export interface OverviewProduct {
  stock: number;
  minStock: number;
  avgCost: number | null;
  lastCost: number | null;
  unknownCostQty: number;
  expiryDate: Date | null;
  reviewStatus: string;
}

/** A product is expiring soon (already expired included) when its expiry is at most this many days away. */
export const EXPIRING_DAYS = 30;

/** The buy price used for value and margin: the average, else the last one. */
export const costOf = (p: Pick<OverviewProduct, "avgCost" | "lastCost">): number | null => p.avgCost ?? p.lastCost ?? null;

/** No usable buy price: none known, or some units on the shelf have none. */
export const hasNoCost = (p: OverviewProduct) => costOf(p) == null || p.unknownCostQty > 0;

/** Visible to Blink customers: only an approved product is. */
export const isOnBlink = (p: Pick<OverviewProduct, "reviewStatus">) => p.reviewStatus === "approved";

export const isExpiringSoon = (p: Pick<OverviewProduct, "expiryDate">, now: Date = new Date()) =>
  p.expiryDate != null && differenceInDays(new Date(p.expiryDate), now) <= EXPIRING_DAYS;

export function matchesFilter(p: OverviewProduct, filter: ProductFilter, now: Date = new Date()): boolean {
  switch (filter) {
    case "all":
      return true;
    case "low":
      return getStockLevel(p) === "low";
    case "out":
      return getStockLevel(p) === "out";
    case "no_cost":
      return hasNoCost(p);
    case "expiring":
      return isExpiringSoon(p, now);
    case "off_blink":
      return !isOnBlink(p);
  }
}

/** Σ stock × buy price over the products with a known buy price and stock above zero. */
export function stockValue(products: OverviewProduct[]): number {
  let total = 0;
  for (const p of products) {
    const cost = costOf(p);
    if (cost != null && p.stock > 0) total += p.stock * cost;
  }
  return Math.round(total * 100) / 100;
}

export type OverviewCounts = Record<ProductFilter, number> & { stockValue: number };

export function overviewCounts(products: OverviewProduct[], now: Date = new Date()): OverviewCounts {
  const counts: OverviewCounts = { all: products.length, low: 0, out: 0, no_cost: 0, expiring: 0, off_blink: 0, stockValue: stockValue(products) };
  for (const p of products) {
    for (const f of ["low", "out", "no_cost", "expiring", "off_blink"] as const) if (matchesFilter(p, f, now)) counts[f]++;
  }
  return counts;
}

/**
 * Width (0-100) of the thin level bar: against the minimum when one is set, else against 20 units, capped at 100.
 * A negative stock is a full (red) bar and an empty shelf keeps a sliver so the bar stays visible, as in the mockup.
 */
export function stockBarPercent(stock: number, minStock: number): number {
  if (stock < 0) return 100;
  const full = minStock > 0 ? minStock : 20;
  return Math.max(3, Math.min(100, Math.round((stock / full) * 100)));
}
