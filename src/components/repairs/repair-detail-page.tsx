"use client";

import { useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { getRepairJob, getRepairJobs } from "@/app/repairs/actions";
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useRefusedOps, useRepairForms, useRepairRefs } from "@/hooks/use-repair-local";
import { useRouteId } from "@/hooks/use-route-id";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { isTempId } from "@/lib/offline/api-call";
import { RefusedNotice } from "./refused-notice";
import {
  REPAIRS_LIST_KEY,
  REPAIRS_MIN_ROLE,
  hydrateDetail,
  opIdOfTemp,
  partialDetailFromRow,
  repairItemKey,
  resolveTempId,
  toDetailWire,
  toListData,
  type RepairDetailWire,
  type RepairListData,
} from "@/lib/offline/repairs-data";
import { ensureOk, putSnapshot, SnapshotFetchError } from "@/lib/offline/snapshots";
import { RepairDetailClient } from "./repair-detail-client";

/**
 * One ticket: the id comes from the URL, the ticket from its `repairs.item.<id>` snapshot (prefetched from the list, or saved when
 * opened, or made on this till). A ticket the list knows but whose detail was never saved is shown from its list row, flagged partial.
 */
export function RepairDetailPage() {
  const id = useRouteId("/repairs");
  const router = useRouter();
  const { t } = useTranslation();
  const { db } = useSync();
  const { user } = useAuth();
  const refs = useRepairRefs();
  const { products } = useRepairForms();
  const temp = !!id && isTempId(id);
  const refused = useRefusedOps(id);
  const createRefused = temp && id ? refused.find((o) => o.opId === opIdOfTemp(id)) : undefined;

  const snap = useSnapshot<RepairDetailWire>(
    id ? repairItemKey(id) : null,
    async () => {
      // A ticket made on this till has no server record yet: nothing to fetch, the saved copy is the truth.
      if (temp) throw new SnapshotFetchError("This ticket is waiting to be sent.", "network");
      return toDetailWire(ensureOk(await getRepairJob(id!)).job);
    },
    { minRole: REPAIRS_MIN_ROLE }
  );

  // Opened on a temp URL after the ticket was sent: go to the real ticket.
  const real = temp && id ? resolveTempId(refs, id) : null;
  useEffect(() => {
    if (real) router.replace(`/repairs/${real}`);
  }, [real, router]);

  // Never saved in full: build it from the list row so every listed ticket opens (flagged partial).
  const needsList = !!id && !temp && !snap.loading && !snap.data;
  const list = useSnapshot<RepairListData>(REPAIRS_LIST_KEY, async () => toListData(ensureOk(await getRepairJobs()).jobs), { minRole: REPAIRS_MIN_ROLE, enabled: needsList });
  const row = needsList ? list.data?.rows.find((r) => r.id === id) : undefined;
  useEffect(() => {
    if (db && row && id) void putSnapshot(db, repairItemKey(id), partialDetailFromRow(row), { minRole: REPAIRS_MIN_ROLE }).catch(() => undefined);
  }, [db, row, id]);

  const wire = createRefused ? null : snap.data;
  const job = useMemo(() => (wire ? hydrateDetail(wire) : null), [wire]);

  // A ticket made on this till that Blink refused: it was never saved, so it takes no actions (the saved copy may still be on this PC).
  if (createRefused) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 p-4 md:p-6">
        <RefusedNotice ops={[createRefused]} ticket />
        <Link href="/repairs" className="text-sm underline">{t("repairs.title")}</Link>
      </div>
    );
  }
  if (!id || snap.loading || (needsList && list.loading) || (real && !wire)) {
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  if (!wire || !job) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 p-4 md:p-6">
        {snap.error ? <p className="text-destructive">{snap.error}</p> : snap.notSaved ? <NotSavedYet onRetry={() => void snap.refresh()} /> : <p>{t("repairs.offline.notFound")}</p>}
        <Link href="/repairs" className="text-sm underline">{t("repairs.title")}</Link>
      </div>
    );
  }
  if (wire.deleted) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 p-4 md:p-6">
        <p>{t("repairs.offline.deleted")}</p>
        <Link href="/repairs" className="text-sm underline">{t("repairs.title")}</Link>
      </div>
    );
  }
  return (
    <>
      {!temp && <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} className="mx-4 mt-4 md:mx-6" />}
      {refused.length > 0 && <RefusedNotice ops={refused} className="mx-4 mt-4 md:mx-6" />}
      <RepairDetailClient job={job} wire={wire} products={products} shopName={user?.store?.name ?? null} />
    </>
  );
}
