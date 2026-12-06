import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { StoreSettingsPage } from "@/components/store/store-settings-page";
import { getPosSession } from "@/lib/blink/session";

// Store settings, status, hours, delivery and documents — the Blink app's store screens for the till's store.
// Thin page: the store is the `stores.store` snapshot on the client, so it opens offline (read only).
export default async function StorePage() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <StoreSettingsPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
