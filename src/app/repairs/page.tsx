import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { RepairsPageClient } from "@/components/repairs/repairs-page-client";
import { getSession } from "@/lib/blink/session";

/**
 * Thin page: nothing of the shop is rendered on the server. The client reads the `repairs.list` snapshot (and this PC's own
 * customers), so the shell is cached and the page opens offline. See docs/offline-page-recipe.md.
 */
export default async function RepairsPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <RepairsPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
