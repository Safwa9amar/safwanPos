"use server";

import { getSession } from "@/lib/auth";
import { AuthError, requirePermission } from "@/lib/blink/session";
import { blinkFetch } from "@/lib/blink/client";
import { catalogError } from "@/lib/blink/catalog-api";
import { toPriceChange, type ApiPriceChange, type PriceChange } from "@/lib/blink/pricing";

/**
 * A product's price history, newest first (max 100): the app's own endpoint,
 * `GET /merchant/products/{id}/price-history`, reached with the POS token.
 * Owner / manager only (blink-server enforces it).
 */
export async function getPriceHistory(productId: string): Promise<{ changes?: PriceChange[]; error?: string }> {
  const session = await getSession();
  if (!session) return { error: "User not authenticated" };
  try {
    await requirePermission("products_manage");
    const { changes } = await blinkFetch<{ changes: ApiPriceChange[] }>(
      `/merchant/products/${encodeURIComponent(productId)}/price-history`
    );
    return { changes: changes.map(toPriceChange) };
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message };
    return { error: catalogError(error, "Failed to load the price history.") };
  }
}
