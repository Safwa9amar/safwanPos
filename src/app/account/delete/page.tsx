import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { DeleteAccountFlow } from "@/components/account/delete-account-flow";

export default function Page() {
  return (
    <AuthGuard>
      <MainLayout>
        <DeleteAccountFlow />
      </MainLayout>
    </AuthGuard>
  );
}
