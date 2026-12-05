import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PurchaseOrderContainer } from "@/components/purchase-order/purchase-order-container";
import { getSession } from "@/lib/blink/session";

// The invoice-scan dialog (opened from this screen) reads the invoice inside a server action (~5-15 s).
export const maxDuration = 60;

/** Thin page: the supplier list comes from this PC's copy; `?supplier=` is read in the browser. */
export default async function NewPurchaseOrderPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <PurchaseOrderContainer />
      </MainLayout>
    </AuthGuard>
  );
}
