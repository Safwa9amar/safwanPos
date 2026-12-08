import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { DashboardPageClient } from "@/components/dashboard/dashboard-page-client";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getPosSession, sessionMay } from "@/lib/blink/session";

/**
 * The app's store dashboard for the till's store (owner / manager). Thin page: the store card and each period are saved copies
 * (`reports.dashboardStore`, `reports.dashboard.<period>`), and the period (`?period=`) is read in the browser, so the shell opens offline.
 */
export default async function DashboardPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (!(await sessionMay({ all: ["reports", "see_costs"] }))) redirect("/");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <DashboardPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
