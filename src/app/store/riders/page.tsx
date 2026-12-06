import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { RidersPage } from "@/components/riders/riders-page";
import { getPosSession } from "@/lib/blink/session";

// Manage Riders (owner / manager): the store's Blink riders, invitations and in-house drivers.
// Thin page: the data is a snapshot read on the client, so the page opens offline (read only).
export default async function RidersPageRoute() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <RidersPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
