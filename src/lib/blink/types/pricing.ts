/**
 * Pricing management (the Blink app's "Pricing" screens): products with Blink's
 * reference price against the merchant's own, and the suggestion / review
 * status. Wire shape = `GET /merchant/stores/{id}/products`; the price rules
 * live in `@/lib/blink/pricing` (mirrors blink-server `decidePriceSuggestion`).
 */
import { decidePrice, referencePrice } from "@/lib/blink/pricing";

export type SuggestionStatus = "pending" | "accepted" | "rejected";
export type ProductReview = "approved" | "pending" | "rejected";

/** One row of `GET /merchant/stores/{id}/products` (the fields pricing reads). */
export interface ApiMerchantProduct {
  id: string;
  title: string;
  description: string | null;
  image: string | null;
  photos: string[] | null;
  barcode: string | null;
  brand: string | null;
  category: string | null;
  unit: string | null;
  price: number | string;
  blink_price: number | string | null;
  suggested_price: number | string | null;
  suggestion_status: SuggestionStatus | null;
  review_status: ProductReview | null;
  review_note: string | null;
  library_product_id: string | null;
  is_available: boolean;
  updated_at?: string;
}

/** The pricing view model both screens use. */
export interface PricingProduct {
  id: string;
  name: string;
  description: string;
  barcode: string;
  brand: string;
  category: string;
  unit: string;
  image: string | null;
  /** What customers pay now. */
  finalPrice: number;
  /** What the shop's till charges (only known from this PC's products). */
  tillPrice?: number;
  /** Blink's reference price; 0 = none. */
  blinkPrice: number;
  suggestedPrice: number | null;
  suggestionStatus: SuggestionStatus | null;
  reviewStatus: ProductReview;
  reviewNote: string | null;
  /** Added from the Blink library (3-tier view); otherwise a manual product (editor view). */
  isFromLibrary: boolean;
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function toPricingProduct(p: ApiMerchantProduct): PricingProduct {
  const sug = p.suggested_price == null ? null : num(p.suggested_price);
  return {
    id: p.id,
    name: p.title,
    description: p.description?.trim() ?? "",
    barcode: p.barcode?.trim() ?? "",
    brand: p.brand?.trim() ?? "",
    category: p.category?.trim() ?? "",
    unit: p.unit?.trim() ?? "",
    image: p.image || p.photos?.[0] || null,
    finalPrice: num(p.price),
    blinkPrice: num(p.blink_price),
    suggestedPrice: sug,
    suggestionStatus: p.suggestion_status ?? null,
    reviewStatus: p.review_status ?? "approved",
    reviewNote: p.review_note?.trim() || null,
    isFromLibrary: !!p.library_product_id,
  };
}

// ─── Status bucket + filters (the app's PricingFilterSheet) ───────────

export type PriceStatus = "suggested" | "not_suggested" | "pending" | "rejected";
export const PRICE_STATUSES: readonly PriceStatus[] = ["suggested", "not_suggested", "pending", "rejected"];

/** accepted → "suggested" (applied); no suggestion → "not_suggested". */
export function priceStatusOf(s: SuggestionStatus | null | undefined): PriceStatus {
  switch (s) {
    case "pending":
      return "pending";
    case "accepted":
      return "suggested";
    case "rejected":
      return "rejected";
    default:
      return "not_suggested";
  }
}

export type PriceSort = "default" | "price_asc" | "price_desc" | "name_asc";
export const PRICE_SORTS: readonly PriceSort[] = ["default", "price_asc", "price_desc", "name_asc"];

export interface PricingFilters {
  /** A category name, or "All". */
  category: string;
  /** Empty = every status. */
  statuses: PriceStatus[];
  minPrice: string;
  maxPrice: string;
  sort: PriceSort;
}

export const ALL_CATEGORIES = "All";

export const DEFAULT_PRICING_FILTERS: PricingFilters = {
  category: ALL_CATEGORIES,
  statuses: [],
  minPrice: "",
  maxPrice: "",
  sort: "default",
};

/** Count of non-default facets — the filter button's badge. */
export function activeFilterCount(f: PricingFilters): number {
  let n = 0;
  if (f.category !== ALL_CATEGORIES) n++;
  if (f.statuses.length > 0) n++;
  if (f.minPrice.trim() || f.maxPrice.trim()) n++;
  if (f.sort !== "default") n++;
  return n;
}

/** Distinct, non-empty category names, sorted. */
export function distinctCategories(products: Pick<PricingProduct, "category">[]): string[] {
  return [...new Set(products.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** Search (name / barcode), category, status, price range, then sort — as the app's list. */
export function applyPricingFilters(
  products: PricingProduct[],
  filters: PricingFilters,
  search: string
): PricingProduct[] {
  const min = parseFloat(filters.minPrice);
  const max = parseFloat(filters.maxPrice);
  const q = search.trim().toLowerCase();

  const list = products.filter((p) => {
    if (filters.category !== ALL_CATEGORIES && p.category !== filters.category) return false;
    if (q && !p.name.toLowerCase().includes(q) && !p.barcode.includes(q)) return false;
    if (filters.statuses.length > 0 && !filters.statuses.includes(priceStatusOf(p.suggestionStatus))) return false;
    if (!Number.isNaN(min) && p.finalPrice < min) return false;
    if (!Number.isNaN(max) && p.finalPrice > max) return false;
    return true;
  });

  switch (filters.sort) {
    case "price_asc":
      return [...list].sort((a, b) => a.finalPrice - b.finalPrice);
    case "price_desc":
      return [...list].sort((a, b) => b.finalPrice - a.finalPrice);
    case "name_asc":
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    default:
      return list;
  }
}

// ─── Suggesting a price ───────────────────────────────────────────────

/** Parses the price field ("1 250,5" → 1250.5); null when not a positive number. */
export function parsePriceInput(raw: string): number | null {
  const n = parseFloat(raw.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Whether a proposed price applies at once or waits for Blink's review. */
export function priceOutcome(p: Pick<PricingProduct, "blinkPrice" | "finalPrice">, proposed: number) {
  return decidePrice(referencePrice(p.blinkPrice, p.finalPrice), proposed);
}

/** What a product's pricing state means for the live price, for the detail banners. */
export function suggestionNote(p: Pick<PricingProduct, "suggestionStatus" | "suggestedPrice">): "pending" | "rejected" | null {
  if (p.suggestedPrice == null) return null;
  return p.suggestionStatus === "pending" ? "pending" : p.suggestionStatus === "rejected" ? "rejected" : null;
}
