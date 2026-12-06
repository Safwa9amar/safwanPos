import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { StatsPageClient } from "@/components/stats/stats-page-client";
import { getSession } from "@/lib/blink/session";

/** Sales statistics (owner / manager / repair). Thin page: each range is a saved copy (`reports.stats.<range>`), so the shell opens offline. */
export default async function StatsPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <StatsPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
