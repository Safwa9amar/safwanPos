import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { RepairStatsClient } from "@/components/repairs/repair-stats-client";
import { getSession } from "@/lib/blink/session";

export default async function RepairStatsPage() {
  if (!(await getSession())) redirect("/login");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <RepairStatsClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
