import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { OfflineRoleGate } from "@/components/offline/offline-role-gate";
import { RepairPrintPage } from "@/components/repairs/print/repair-print-page";
import { getSession } from "@/lib/blink/session";

/**
 * The customer's claim ticket and the sticker that goes on the device, rendered without the app shell so they print cleanly.
 * Thin item sub-page: the id comes from the URL and `?type=` from `useSearchParams` on the client (one cached shell serves every
 * ticket); the ticket is the saved one and the shop identity the saved invoice settings, so printing needs no server call.
 */
export default async function RepairPrintRoute() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <OfflineRoleGate>
        <RepairPrintPage />
      </OfflineRoleGate>
    </AuthGuard>
  );
}
