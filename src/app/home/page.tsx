import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { HomePageClient } from "@/components/home/home-page-client";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getSession } from "@/lib/blink/session";

/**
 * The launchpad. Thin page: today's numbers come from the `reports.today` snapshots on the client (every role sees the figures,
 * the profit is its own copy), so the shell is cached and the page opens offline.
 */
export default async function HomePage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <HomePageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
