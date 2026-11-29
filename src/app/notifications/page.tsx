import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { NotificationsPageClient } from "@/components/notifications/notifications-page-client";
import { getPosSession } from "@/lib/blink/session";
import { listNotificationPage } from "./actions";

// The merchant's notifications (owner / manager): the Blink app's list with tabs and day groups.
export default async function NotificationsPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  const result = await listNotificationPage(1);

  return (
    <AuthGuard>
      <MainLayout>
        <NotificationsPageClient
          initial={"notifications" in result ? result : null}
          initialError={"error" in result ? result.error : null}
        />
      </MainLayout>
    </AuthGuard>
  );
}
