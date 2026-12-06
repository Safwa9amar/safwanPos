import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { DataPrivacyHome } from "@/components/account/data-privacy-home";

// Data & privacy (owner): policy, terms, data usage and the delete-account flow.
/** Thin page: static text from the translation files (nothing of the shop), so the shell is cached and opens offline. Owner only. */
export default function AccountPage() {
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <DataPrivacyHome />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
