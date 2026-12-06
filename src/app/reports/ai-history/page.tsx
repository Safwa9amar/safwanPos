import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { ReportHistoryClient } from "@/components/reports/report-history-client";
import { getSession } from "@/lib/blink/session";

/** The saved AI reports (owner / manager / repair). Thin page: the list is the `reports.ai.history` saved copy. */
export default async function AiHistoryPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <ReportHistoryClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
