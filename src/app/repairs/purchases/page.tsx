import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { PurchasesPageClient } from "@/components/repairs/purchases/purchases-page-client";
import { getSession } from "@/lib/blink/session";

/** Thin page: the client reads the `repairs.purchases` snapshot. */
export default async function RepairPurchasesPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <PurchasesPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
