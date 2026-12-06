import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { BackupClient } from "@/components/settings/backup/backup-client";
import { OfflineExplained } from "@/components/settings/offline-explained";
import { getSession } from "@/lib/blink/session";

/** The shell is cached so the page opens offline; backup and restore need Blink, so offline it only explains that. */
export default async function BackupPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/pos");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <OfflineExplained titleKey="settings.backup.offlineTitle" bodyKey="settings.backup.offlineBody">
            <BackupClient />
          </OfflineExplained>
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
