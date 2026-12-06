import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { LegalPage } from "@/components/account/legal-page";

/** Thin page: static text from the translation files (nothing of the shop), so the shell is cached and opens offline. Owner only. */
export default function Page() {
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <LegalPage kind="privacy" />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
