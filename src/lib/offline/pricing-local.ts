import type { PricingProduct, ProductReview, SuggestionStatus } from "@/lib/blink/types/pricing";
import type { LocalProduct } from "@/lib/offline/types";

/**
 * Pricing from this PC's own products (Dexie), no cost or margin anywhere: a product row carries only prices.
 * What the till does not keep for sure (Blink's review of a price: pending / rejected, its note) comes from a small
 * `stores.pricing.review` snapshot of the server's answer, laid on top.
 */

/** The fields of a product that Blink staff change (a review), as the snapshot keeps them. Only products with something to report are listed. */
export interface PricingReviewRow {
  id: string;
  suggestedPrice: number | null;
  suggestionStatus: SuggestionStatus | null;
  reviewStatus: ProductReview;
  reviewNote: string | null;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** A local product -> the pricing list's view model. `finalPrice` = what customers pay (the online price; the till price when none). */
export function localToPricingProduct(p: LocalProduct): PricingProduct {
  const sug = p.suggested_price == null ? null : num(p.suggested_price);
  return {
    id: p.id,
    name: p.title,
    description: p.description?.trim() ?? "",
    barcode: p.barcodes?.[0]?.trim() ?? "",
    brand: p.brand?.trim() ?? "",
    category: p.category?.trim() ?? "",
    unit: p.sale_unit?.trim() ?? "",
    image: p.image || p.photos?.[0] || null,
    finalPrice: num(p.online_price ?? p.price),
    blinkPrice: num(p.blink_price),
    suggestedPrice: sug,
    suggestionStatus: (p.suggestion_status ?? null) as SuggestionStatus | null,
    reviewStatus: ((p.review_status ?? "approved") as ProductReview),
    reviewNote: p.review_note?.trim() || null,
    isFromLibrary: !!p.library_product_id,
  };
}

/** The part of the server's pricing list worth keeping: products that have a suggestion or are not approved. */
export function reviewRowsOf(products: readonly PricingProduct[]): PricingReviewRow[] {
  return products
    .filter((p) => p.suggestionStatus !== null || p.reviewStatus !== "approved")
    .map((p) => ({ id: p.id, suggestedPrice: p.suggestedPrice, suggestionStatus: p.suggestionStatus, reviewStatus: p.reviewStatus, reviewNote: p.reviewNote }));
}

/**
 * Lays the saved review rows on the local products. A row only wins when it was fetched AFTER the local product last changed
 * (`reviewSavedAt` vs the product's `updated_at`), so a newer local change (a price sent from this till and already pulled back) is
 * never covered by an older server answer. Products without a row keep what this PC has.
 */
export function withReview(products: readonly LocalProduct[], rows: readonly PricingReviewRow[] | null, reviewSavedAt: string | null): PricingProduct[] {
  const byId = new Map((rows ?? []).map((r) => [r.id, r]));
  const savedMs = reviewSavedAt ? Date.parse(reviewSavedAt) : NaN;
  return products.map((p) => {
    const base = localToPricingProduct(p);
    const r = byId.get(p.id);
    if (!r || !Number.isFinite(savedMs)) return base;
    const changedMs = Date.parse(p.updated_at);
    if (Number.isFinite(changedMs) && changedMs > savedMs) return base;
    return { ...base, suggestedPrice: r.suggestedPrice, suggestionStatus: r.suggestionStatus, reviewStatus: r.reviewStatus, reviewNote: r.reviewNote };
  });
}
