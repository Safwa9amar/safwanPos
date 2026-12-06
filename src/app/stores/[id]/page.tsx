import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { StoreDetailPage } from "@/components/stores/store-detail-page";
import { getPosSession } from "@/lib/blink/session";

// Read-only overview of one store of the owner. Thin item page: never reads `params` (one cached shell answers every id);
// the client reads the id from the URL (`useRouteId`) and the store from its snapshot.
export default async function StoreDetailRoute() {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate allow="owner">
          <StoreDetailPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
