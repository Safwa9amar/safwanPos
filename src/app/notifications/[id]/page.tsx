import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { NotificationDetail } from "@/components/notifications/notification-detail";
import { getPosSession } from "@/lib/blink/session";
import { getNotificationDetail } from "../actions";

// One notification, in the layout of its kind (also the target of a push or a bell tap).
export default async function NotificationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getPosSession();
  if (!session) redirect("/login");

  const { id } = await params;
  const result = await getNotificationDetail(id);

  return (
    <AuthGuard>
      <MainLayout>
        <NotificationDetail
          notification={"notification" in result ? result.notification : null}
          initialError={"error" in result ? result.error : null}
        />
      </MainLayout>
    </AuthGuard>
  );
}
