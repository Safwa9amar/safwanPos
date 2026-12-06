import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { PaymentStatusClient } from "@/components/blink-cash/payment-status-client";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getPosSession } from "@/lib/blink/session";

/** Thin page (offline recipe): the frame only. The data comes from saved snapshots on the client, so this shell is cached. */
export default async function PaymentStatusPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");
  if (session.posRole !== "owner") redirect("/");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <PaymentStatusClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
