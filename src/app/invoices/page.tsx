import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { InvoicesPageClient } from "@/components/invoices/invoices-page-client";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getSession } from "@/lib/blink/session";

/**
 * The invoices list (same people as the sales history). Thin page: it renders nothing of the shop on the server and reads this PC's
 * copy of the invoices, so the shell opens offline.
 */
export default async function InvoicesPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <InvoicesPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
