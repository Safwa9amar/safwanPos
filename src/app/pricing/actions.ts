"use server";

import { codeOf } from "@/lib/blink/error-code";
import { revalidatePath } from "next/cache";

import { getPriceHistory } from "@/app/inventory/pricing-actions";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { AuthError, requirePermission, requireTenantId } from "@/lib/blink/session";
import type { PriceChange } from "@/lib/blink/pricing";
import {
  toPricingProduct,
  type ApiMerchantProduct,
  type PricingProduct,
} from "@/lib/blink/types/pricing";

// The Blink app's merchant product endpoints, reached with the POS token (owner / manager).
// The store id always comes from the session.

type Failure = { error: string; code?: string };

function fail(e: unknown): Failure {
  if (e instanceof BlinkApiError) return { error: e.message, code: codeOf(e) };
  if (e instanceof AuthError) return { error: e.message, code: "forbidden" };
  // Next's login / lock redirect must propagate.
  throw e;
}

/** Every product of the session store, all review states (the app's pricing list). */
export async function listPricingProducts(): Promise<{ products: PricingProduct[] } | Failure> {
  try {
    await requirePermission("online_manage");
    const storeId = await requireTenantId();
    const res = await blinkFetch<{ products: ApiMerchantProduct[] }>(
      `/merchant/stores/${encodeURIComponent(storeId)}/products`
    );
    return { products: res.products.map(toPricingProduct) };
  } catch (e) {
    return fail(e);
  }
}

export interface SuggestResult {
  product: PricingProduct;
  /** `accepted` = applied at once; otherwise Blink reviews it first. */
  outcome: "applied" | "review";
}

/**
 * Proposes a new selling price (`PATCH /merchant/products/{id}` with `suggested_price`):
 * within ±20 % of Blink's reference the server applies it, further away it waits for review.
 * 409 `stale` = Blink reviewed the product meanwhile — reload and retry.
 */
export async function suggestPrice(productId: string, price: number): Promise<SuggestResult | Failure> {
  if (!/^[0-9a-f-]{36}$/i.test(productId)) return { error: "Invalid product.", code: "invalid" };
  if (!Number.isFinite(price) || price <= 0) return { error: "Invalid price.", code: "price_invalid" };
  try {
    await requirePermission("online_manage");
    const res = await blinkFetch<{ product: ApiMerchantProduct }>(
      `/merchant/products/${encodeURIComponent(productId)}`,
      { method: "PATCH", body: { suggested_price: price } }
    );
    const product = toPricingProduct(res.product);
    revalidatePath("/pricing");
    revalidatePath("/inventory");
    return { product, outcome: product.suggestionStatus === "pending" ? "review" : "applied" };
  } catch (e) {
    return fail(e);
  }
}

/** A product's price history, newest first (reuses the inventory action). */
export async function loadPriceHistory(productId: string): Promise<{ changes?: PriceChange[]; error?: string }> {
  return getPriceHistory(productId);
}
