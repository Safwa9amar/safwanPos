import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { ProfilePageClient } from "@/components/settings/profile-page-client";
import { getSession } from "@/lib/blink/session";

/**
 * The merchant's profile: editable for the owner, read-only for staff. Thin page: the owner's profile comes from the
 * `account.profile` snapshot on the client, so the shell is cached and the page opens offline.
 */
export default async function ProfilePage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <ProfilePageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
