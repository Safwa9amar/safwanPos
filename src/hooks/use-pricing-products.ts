"use client";

import { useCallback, useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { listPricingProducts } from "@/app/pricing/actions";
import { useSync } from "@/context/sync-context";
import { useSnapshot } from "@/hooks/use-snapshot";
import type { PricingProduct } from "@/lib/blink/types/pricing";
import { getMeta } from "@/lib/offline/db";
import { newestFirst, reviewRowsOf, withReview, type PricingReviewRow } from "@/lib/offline/pricing-local";
import { ensureOk } from "@/lib/offline/snapshots";
import { PRICING_REVIEW_KEY } from "@/lib/offline/stores-snapshots";

/**
 * What the pricing screens show: this PC's own products (no cost or margin is ever read here), with Blink's review of each price
 * (pending / rejected, its note) laid on top from the `stores.pricing.review` snapshot. `ready` is false until the first full pull landed.
 * `refresh` asks the server for the review again (the till's copy follows by itself through sync).
 */
export function usePricingProducts(): { products: PricingProduct[] | null; ready: boolean; error: string | null; savedAt: string | null; fromCache: boolean; refresh: () => Promise<void> } {
  const { db } = useSync();
  const local = useLiveQuery(async () => (db ? { products: await db.products.toArray(), synced: !!(await getMeta<string>(db, "cursor")) } : undefined), [db]);
  const review = useSnapshot<PricingReviewRow[]>(PRICING_REVIEW_KEY, async () => reviewRowsOf(ensureOk(await listPricingProducts()).products), { minRole: "admin" });
  const { refresh: refreshReview } = review;
  const refresh = useCallback(() => refreshReview(), [refreshReview]);
  const products = useMemo(() => (local ? withReview(newestFirst(local.products), review.data, review.savedAt) : null), [local, review.data, review.savedAt]);
  return { products, ready: !!local?.synced, error: review.error, savedAt: review.savedAt, fromCache: review.fromCache, refresh };
}
