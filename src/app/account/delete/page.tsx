import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { DeleteAccountFlow } from "@/components/account/delete-account-flow";
import { OfflineExplained } from "@/components/settings/offline-explained";

/** The shell is cached so the page opens offline; deleting the account needs Blink (it checks dues and orders), so offline it only explains that. */
export default function Page() {
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <OfflineExplained titleKey="settings.delete.offlineTitle" bodyKey="settings.delete.offlineBody">
            <DeleteAccountFlow />
          </OfflineExplained>
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
