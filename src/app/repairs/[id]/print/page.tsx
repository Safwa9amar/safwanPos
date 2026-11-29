import { redirect } from "next/navigation";
import { isRedirectError } from "next/dist/client/components/redirect-error";

import { AuthGuard } from "@/components/auth-guard";
import { RepairPrint } from "@/components/repairs/print/repair-print";
import { blinkFetch } from "@/lib/blink/client";
import { getPosProfile, getSession } from "@/lib/blink/session";
import type { ApiSettings } from "@/lib/blink/types/settings";
import { getRepairJob } from "../../actions";

async function loadShop() {
  try {
    const { store, settings } = await blinkFetch<ApiSettings>("/pos/settings");
    return {
      name: store.name,
      address: settings.address ?? null,
      phone: store.phone,
      logoUrl: store.logo,
      invoiceFooter: settings.invoice_footer ?? null,
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    // Settings unreadable (older server): fall back to the store identity alone.
    const profile = await getPosProfile();
    return profile
      ? { name: profile.store.name, address: null, phone: profile.user.phone, logoUrl: profile.store.logo, invoiceFooter: null }
      : null;
  }
}

/**
 * The customer's claim ticket and the sticker that goes on the device, both
 * rendered without the app shell so they print cleanly.
 */
export default async function RepairPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ type?: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");

  const [{ id }, { type }] = await Promise.all([params, searchParams]);
  // Store name / logo / phone come from the Blink store; address and footer from `stores.pos_settings`.
  const [result, shop] = await Promise.all([getRepairJob(id), loadShop()]);

  return (
    <AuthGuard>
      {"error" in result ? (
        <div className="p-4">Error: {result.error}</div>
      ) : (
        <RepairPrint job={result.job} shop={shop} mode={type === "label" ? "label" : "ticket"} />
      )}
    </AuthGuard>
  );
}
