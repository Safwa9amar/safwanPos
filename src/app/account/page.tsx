import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { DataPrivacyHome } from "@/components/account/data-privacy-home";

// Data & privacy (owner): policy, terms, data usage and the delete-account flow.
export default function AccountPage() {
  return (
    <AuthGuard>
      <MainLayout>
        <DataPrivacyHome />
      </MainLayout>
    </AuthGuard>
  );
}
