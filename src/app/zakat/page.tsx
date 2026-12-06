import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { ZakatPageClient } from "@/components/zakat/zakat-page-client";
import { getSession } from "@/lib/blink/session";

/** Zakat (owner / manager). Thin page: the overview is the `reports.zakat` saved copy and every write can be queued. */
export default async function ZakatPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <ZakatPageClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
