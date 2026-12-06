import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { ReportsPageClient } from "@/components/reports/reports-page-client";
import { getSession } from "@/lib/blink/session";

/** The AI business report (owner / manager / repair). Thin page; generating a report needs the internet (the button says so offline). */
export default async function ReportsPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <ReportsPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
