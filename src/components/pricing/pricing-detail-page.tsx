"use client";

import { Loader2 } from "lucide-react";

import { ProductPricingDetail } from "@/components/pricing/product-pricing-detail";
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { useRouteId } from "@/hooks/use-route-id";
import { usePricingProducts } from "@/hooks/use-pricing-products";

/** `/pricing/[id]`: the id comes from the URL; the product from this PC's own copy (no server round trip, works offline). */
export function PricingDetailPage() {
  const id = useRouteId("/pricing");
  const data = usePricingProducts();
  if (!id || (!data.ready && data.products === null)) {
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  if (!data.ready) return <div className="mx-auto w-full max-w-2xl p-4 md:p-6"><NotSavedYet onRetry={() => void data.refresh()} /></div>;
  const product = data.products?.find((p) => p.id === id) ?? null;
  return <ProductPricingDetail initialProduct={product} initialError={product ? null : data.error} onReload={data.refresh} />;
}
