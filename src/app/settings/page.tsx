import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { SettingsPageClient } from "@/components/settings/settings-page-client";

/** Thin page: every setting here lives in this browser (theme, language, sound...), so the shell is cached and opens offline. */
export default function SettingsPage() {
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <SettingsPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
