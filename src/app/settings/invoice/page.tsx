import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { InvoiceSettingsClient } from "@/components/settings/invoice/invoice-settings-client";
import { getSession } from "@/lib/blink/session";

/**
 * Thin page: nothing of the shop is rendered on the server (the client reads the `settings.invoice` snapshot), so the shell is
 * cached and the page opens offline. Reference conversion, see docs/offline-page-recipe.md.
 */
export default async function InvoiceSettingsPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>
          <InvoiceSettingsClient />
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
