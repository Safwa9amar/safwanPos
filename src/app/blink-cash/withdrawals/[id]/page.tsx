import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { WithdrawalStatusClient } from "@/components/blink-cash/withdrawal-status-client";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getPosSession } from "@/lib/blink/session";

/** Thin page (offline recipe): the frame only. The data is read on the client, so this shell is cached. */
export default async function WithdrawalStatusPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <WithdrawalStatusClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
