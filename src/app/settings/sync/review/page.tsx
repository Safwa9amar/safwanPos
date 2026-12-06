import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { ReviewPageClient } from "@/components/sync/review-page-client";
import { getSession } from "@/lib/auth";

export const metadata = { title: "To review" };

/** Thin page: the client reads the `sync.issues.open` snapshot, so the shell is cached and the list opens offline. */
export default async function ReviewPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <ReviewPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
