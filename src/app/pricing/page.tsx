import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { PricingPage } from "@/components/pricing/pricing-page";
import { getPosSession } from "@/lib/blink/session";

// Pricing management — the Blink app's pricing list for the till's store (owner / manager).
// Thin page: products come from this PC's own copy on the client, so it opens offline.
export default async function PricingRoute() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <PricingPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
