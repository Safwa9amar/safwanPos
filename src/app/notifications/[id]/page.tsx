import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { NotificationDetailPage } from "@/components/notifications/notification-detail-page";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getPosSession } from "@/lib/blink/session";

/**
 * One notification (also the target of a push or a bell tap). Thin item page: it never reads `params` (one cached shell answers
 * every id); the client reads the id from the URL with `useRouteId`. Reference conversion, see docs/offline-page-recipe.md.
 */
export default async function NotificationDetailRoute() {
  if (!(await getPosSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <NotificationDetailPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
