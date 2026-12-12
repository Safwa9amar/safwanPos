import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { WithdrawClient } from "@/components/blink-cash/withdraw-client";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getPosSession } from "@/lib/blink/session";

/** Thin page (offline recipe): the frame only. The data is read on the client, so this shell is cached. */
export default async function WithdrawPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <WithdrawClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
