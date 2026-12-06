"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";

import { getRepairJob } from "@/app/repairs/actions";
import { getCompanyProfile } from "@/app/settings/invoice/actions";
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useRefusedOps } from "@/hooks/use-repair-local";
import { useRouteId } from "@/hooks/use-route-id";
import { RefusedNotice } from "../refused-notice";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import { INVOICE_SNAP_KEY } from "@/lib/offline/invoice-profile";
import { REPAIRS_MIN_ROLE, hydrateDetail, opIdOfTemp, repairItemKey, toDetailWire, type RepairDetailWire } from "@/lib/offline/repairs-data";
import { ensureOk, SnapshotFetchError } from "@/lib/offline/snapshots";
import { isTempId } from "@/lib/offline/api-call";
import { RepairPrint } from "./repair-print";

/**
 * The claim ticket / sticker. Prints from what is saved on this PC: the ticket (`repairs.item.<id>`, also a ticket made offline)
 * and the shop identity from the saved invoice settings (`settings.invoice`), so no server call is needed at print time.
 * A ticket that has no real number yet prints its provisional reference, marked as provisional.
 */
export function RepairPrintPage() {
  const id = useRouteId("/repairs");
  const type = useSearchParams().get("type");
  const { t } = useTranslation();
  const { user } = useAuth();
  const { state } = useSync();
  const temp = !!id && isTempId(id);
  const refused = useRefusedOps(id);
  const createRefused = temp && id ? refused.find((o) => o.opId === opIdOfTemp(id)) : undefined;

  const snap = useSnapshot<RepairDetailWire>(
    id ? repairItemKey(id) : null,
    async () => {
      if (temp) throw new SnapshotFetchError("This ticket is waiting to be sent.", "network");
      return toDetailWire(ensureOk(await getRepairJob(id!)).job);
    },
    { minRole: REPAIRS_MIN_ROLE }
  );
  const profile = useSnapshot<CompanyProfile>(INVOICE_SNAP_KEY, async () => ensureOk(await getCompanyProfile()).profile, { minRole: "admin_repair" });

  const job = useMemo(() => (snap.data && !snap.data.deleted ? hydrateDetail(snap.data) : null), [snap.data]);
  const online = state.connectivity === "online";
  const shop = useMemo(() => {
    const p = profile.data;
    const name = p?.name ?? user?.store?.name ?? null;
    // The logo is a remote picture: offline it cannot load, so the ticket prints without it rather than waiting for it.
    return { name, address: p?.address ?? null, phone: p?.phone ?? null, logoUrl: online ? (p?.logoUrl ?? user?.store?.logo ?? null) : null, invoiceFooter: p?.invoiceFooter ?? null };
  }, [profile.data, user, online]);

  // A ticket Blink refused was never saved: nothing to hand to a customer.
  if (createRefused) {
    return (
      <div className="mx-auto w-full max-w-md space-y-4 p-4">
        <RefusedNotice ops={[createRefused]} ticket />
        <Link href="/repairs" className="text-sm underline">{t("repairs.title")}</Link>
      </div>
    );
  }
  if (!id || snap.loading) {
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  if (!job) {
    return (
      <div className="mx-auto w-full max-w-md space-y-4 p-4">
        {snap.error ? <p className="text-destructive">{snap.error}</p> : snap.notSaved ? <NotSavedYet onRetry={() => void snap.refresh()} /> : <p>{t("repairs.offline.notFound")}</p>}
        <Link href="/repairs" className="text-sm underline">{t("repairs.title")}</Link>
      </div>
    );
  }
  return (
    <>
      {/* A ticket only known from the list prints without its accessories, condition and notes: say so before it is handed over. */}
      {snap.data?.partial && (
        <p className="mx-auto mb-2 w-full max-w-md rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900 print:hidden" role="alert">
          {t("repairs.offline.partialPrint")}
        </p>
      )}
      <RepairPrint job={job} shop={shop} mode={type === "label" ? "label" : "ticket"} />
    </>
  );
}
