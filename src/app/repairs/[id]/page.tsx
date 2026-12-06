import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { RepairDetailPage } from "@/components/repairs/repair-detail-page";
import { getSession } from "@/lib/blink/session";

/**
 * One ticket. Thin item page: it never reads `params` (one cached shell answers every id); the client reads the id from the URL
 * (`useRouteId`) and the ticket from its `repairs.item.<id>` snapshot.
 */
export default async function RepairJobPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <RepairDetailPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
