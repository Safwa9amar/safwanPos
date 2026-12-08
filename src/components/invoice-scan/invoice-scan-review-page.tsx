"use client";

import { useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";

import { getInvoiceScan } from "@/app/purchases/scan/actions";
import { InvoiceScanReview } from "@/components/invoice-scan/invoice-scan-review";
import { ScanErrorBanner } from "@/components/invoice-scan/scan-error";
import { SavedDataNote } from "@/components/offline/saved-data-note";
import { SnapshotGate } from "@/components/stores/snapshot-states";
import { useSync } from "@/context/sync-context";
import { useRouteId } from "@/hooks/use-route-id";
import { useSnapshot } from "@/hooks/use-snapshot";
import { isScanError, type InvoiceScan, type ScanActionError } from "@/lib/blink/types/invoice-scan";
import type { SupplierOption } from "@/lib/invoice-scan/review";
import { SnapshotFetchError } from "@/lib/offline/snapshots";
import { scanKey } from "@/lib/offline/stores-snapshots";
import { suppliersView } from "@/lib/offline/supplier-data";

/**
 * Review of an AI-read supplier invoice (owner / manager). Thin item page: the id comes from the URL, the scan from its snapshot
 * (stored when it was first opened online) and the suppliers from this PC's own list. It opens offline to read; saving and
 * discarding need the internet (they change stock and costs in one server transaction).
 */
export function InvoiceScanReviewPage() {
  const id = useRouteId("/purchases/scan");
  const supplierParam = useSearchParams().get("supplier");
  const { db } = useSync();
  const lastError = useRef<ScanActionError | null>(null);
  const snap = useSnapshot<InvoiceScan>(
    id ? scanKey(id) : null,
    async () => {
      const res = await getInvoiceScan(id!);
      if (isScanError(res)) {
        lastError.current = res;
        throw new SnapshotFetchError(res.error, res.code);
      }
      lastError.current = null;
      return res.scan;
    },
    { minRole: "perm:purchases" }
  );
  const suppliers = useLiveQuery<SupplierOption[] | undefined>(
    async () => (db ? suppliersView(await db.suppliers.toArray()).map((s) => ({ id: s.id, name: s.name, phone: s.phone, balance: s.balance })) : undefined),
    [db]
  );

  return (
    <SnapshotGate snap={snap} waiting={!id || suppliers === undefined}>
      {(scan) =>
        scan ? (
          <>
            <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} className="mx-4 mt-4 md:mx-6" />
            <InvoiceScanReview key={`${scan.id}:${scan.status}`} scan={scan} suppliers={suppliers ?? []} preselectSupplierId={supplierParam} />
          </>
        ) : (
          <div className="mx-auto max-w-xl p-6">
            <ScanErrorBanner code={lastError.current?.code ?? "unknown"} message={snap.error ?? undefined} />
          </div>
        )
      }
    </SnapshotGate>
  );
}
