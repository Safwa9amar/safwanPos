import { redirect } from "next/navigation";

import { InvoiceScanReviewPage } from "@/components/invoice-scan/invoice-scan-review-page";
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { getSession } from "@/lib/blink/session";

// Saving runs a SQL transaction after creating products (~15 s worst case).
export const maxDuration = 60;

// Review of a scanned supplier invoice (owner / manager). Thin item page: never reads `params` or `searchParams`;
// the client reads the id and `?supplier=` from the URL, the scan from its snapshot and the suppliers from this PC.
export default async function InvoiceScanReviewRoute() {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <InvoiceScanReviewPage />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
