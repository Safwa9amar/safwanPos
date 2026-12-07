import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { OnlineHomeClient } from "@/components/online/online-home-client";
import { getPosSession } from "@/lib/blink/session";

// The home of the "Selling on Blink" area (owner / manager). Thin page: its figures come from this PC's own
// products and the live counters on the client, so the shell is cached and the page opens offline.
export default async function OnlineHomeRoute() {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner" && session.posRole !== "manager") redirect("/pos");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <OnlineHomeClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
