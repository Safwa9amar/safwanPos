import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { StoresPage } from "@/components/stores/stores-page";
import { getPosSession } from "@/lib/blink/session";

// My stores (owner only): every store of the account + the all-stores dashboard.
// Thin page: no shop data in the HTML; the list is the `stores.list` snapshot on the client (opens offline).
export default async function StoresRoute() {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate allow="owner">
          <StoresPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
