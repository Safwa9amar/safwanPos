import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { NotificationsPageClient } from "@/components/notifications/notifications-page-client";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getPosSession } from "@/lib/blink/session";

/**
 * The merchant's notifications (owner / manager). Thin page: the list comes from the `notifications.list` snapshot on the client,
 * so the shell is cached and the page opens offline. Reference conversion, see docs/offline-page-recipe.md.
 */
export default async function NotificationsPage() {
  if (!(await getPosSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <NotificationsPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
