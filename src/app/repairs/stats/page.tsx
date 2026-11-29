import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { RepairStatsClient } from "@/components/repairs/repair-stats-client";
import { getSession } from "@/lib/blink/session";

export default async function RepairStatsPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <AuthGuard>
      <MainLayout>
        <RepairStatsClient />
      </MainLayout>
    </AuthGuard>
  );
}
