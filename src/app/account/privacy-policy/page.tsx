import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { LegalPage } from "@/components/account/legal-page";

export default function Page() {
  return (
    <AuthGuard>
      <MainLayout>
        <LegalPage kind="privacy" />
      </MainLayout>
    </AuthGuard>
  );
}
