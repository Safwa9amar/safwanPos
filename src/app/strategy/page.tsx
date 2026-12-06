import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { StrategyPageClient } from "@/components/strategy/strategy-page-client";
import { getSession } from "@/lib/blink/session";

/** Store strategy (owner / manager). Thin page: the plan and the conversation are saved copies; the AI chat needs the internet. */
export default async function StrategyPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <StrategyPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
