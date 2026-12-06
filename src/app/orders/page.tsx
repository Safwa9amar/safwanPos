import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { OrdersPageClient } from "@/components/orders/orders-page-client";
import { getPosSession } from "@/lib/blink/session";

// Online (Blink app) orders for this store: accept / reject / mark ready.
// Thin page: the list is a snapshot read on the client (opens offline, read only; accepting and rejecting need the internet).
export default async function OrdersPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <OrdersPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
