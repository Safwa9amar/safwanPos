import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { CustomersPage } from "@/components/private-customers/customers-page";
import { getPosSession } from "@/lib/blink/session";

// Private-store customers (owner / manager): the Private switch, requests, members and the invite link.
// Thin page: the data is a snapshot read on the client, so the page opens offline (read only).
export default async function CustomersPageRoute() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <CustomersPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
