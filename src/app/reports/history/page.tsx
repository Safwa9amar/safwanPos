import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { SalesHistoryClient } from "@/components/reports/sales-history-client";
import { getSession } from "@/lib/blink/session";

/**
 * The sales history (view: owner / manager / repair). Thin page: the last 30 days (and every range opened before) are saved copies,
 * and the sales made on this till are merged in from the local database, so the shell opens offline.
 */
export default async function SalesHistoryPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <SalesHistoryClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
