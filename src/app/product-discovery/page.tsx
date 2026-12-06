import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { ProductDiscoveryPage } from "@/components/product-discovery/product-discovery-page";
import { getSession } from "@/lib/auth";

// Blink Library browser. Thin page: the categories are a snapshot read on the client, so it opens offline (browse only).
export default async function ProductDiscoveryRoute() {
  const session = await getSession();
  if (!session) {
    redirect("/login");
  }

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <ProductDiscoveryPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
