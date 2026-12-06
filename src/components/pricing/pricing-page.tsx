"use client";

import { useSearchParams } from "next/navigation";

import { PricingPageClient } from "@/components/pricing/pricing-page-client";
import { PRICE_STATUSES, type PriceStatus } from "@/lib/blink/types/pricing";

/** `/pricing`: the optional `?status=` filter is read from the URL on the client (the shell is shared and carries no shop data). */
export function PricingPage() {
  const first = useSearchParams().get("status") ?? "";
  const initialStatus = (PRICE_STATUSES as readonly string[]).includes(first) ? (first as PriceStatus) : null;
  return <PricingPageClient initialStatus={initialStatus} />;
}
