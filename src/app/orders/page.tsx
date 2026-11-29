import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OrdersPageClient } from "@/components/orders/orders-page-client";
import { getPosSession } from "@/lib/blink/session";
import { getOrders } from "./actions";

// Online (Blink app) orders for this store: accept / reject / mark ready.
export default async function OrdersPage() {
  const session = await getPosSession();
  if (!session) redirect("/login");

  const result = await getOrders("active");

  return (
    <AuthGuard>
      <MainLayout>
        <OrdersPageClient
          initialOrders={"orders" in result ? result.orders : []}
          initialError={"error" in result ? result.error : null}
        />
      </MainLayout>
    </AuthGuard>
  );
}
