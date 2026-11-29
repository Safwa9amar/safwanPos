import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PricingPageClient } from "@/components/pricing/pricing-page-client";
import { getPosSession } from "@/lib/blink/session";
import { PRICE_STATUSES, type PriceStatus } from "@/lib/blink/types/pricing";
import { listPricingProducts } from "./actions";

// Pricing management — the Blink app's pricing list for the till's store (owner / manager).
export default async function PricingPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>;
}) {
  const session = await getPosSession();
  if (!session) redirect("/login");

  const [{ status }, result] = await Promise.all([searchParams, listPricingProducts()]);
  const first = Array.isArray(status) ? status[0] : status;
  const initialStatus = (PRICE_STATUSES as readonly string[]).includes(first ?? "") ? (first as PriceStatus) : null;

  return (
    <AuthGuard>
      <MainLayout>
        <PricingPageClient
          initialProducts={"products" in result ? result.products : null}
          initialError={"error" in result ? result.error : null}
          initialStatus={initialStatus}
        />
      </MainLayout>
    </AuthGuard>
  );
}
