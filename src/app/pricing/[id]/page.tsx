import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { PricingDetailPage } from "@/components/pricing/pricing-detail-page";
import { getPosSession } from "@/lib/blink/session";

// One product's pricing: Blink's 3-tier view for library products, the price editor for manual ones.
// Thin item page: never reads `params`; the client reads the id from the URL and the product from this PC's copy.
export default async function PricingDetailRoute() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <PricingDetailPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
