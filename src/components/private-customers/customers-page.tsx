"use client";

import { getCustomers, getVisibility } from "@/app/store/customers/actions";
import { SavedDataNote } from "@/components/offline/saved-data-note";
import { CustomersPageClient } from "@/components/private-customers/customers-page-client";
import { SnapshotGate } from "@/components/stores/snapshot-states";
import { useSnapshot } from "@/hooks/use-snapshot";
import type { ApiStoreCustomerList, StoreVisibility } from "@/lib/blink/types/private-customers";
import { ensureOk } from "@/lib/offline/snapshots";
import { STORE_CUSTOMERS_KEY } from "@/lib/offline/stores-snapshots";

interface CustomersSnapshot {
  name: string;
  visibility: StoreVisibility;
  list: ApiStoreCustomerList | null;
}

/** My Customers (owner / manager), offline-aware: the store's visibility and the first page of customers are one snapshot. */
export function CustomersPage() {
  const snap = useSnapshot<CustomersSnapshot>(
    STORE_CUSTOMERS_KEY,
    async () => {
      const vis = ensureOk(await getVisibility());
      const list = vis.visibility === "private" ? ensureOk(await getCustomers("", 1)).list : null;
      return { name: vis.name, visibility: vis.visibility, list };
    },
    { minRole: "admin" }
  );
  return (
    <SnapshotGate snap={snap}>
      {(d) => (
        <>
          <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} className="mx-auto mt-4 max-w-3xl" />
          <CustomersPageClient
            storeName={d?.name ?? ""}
            initialVisibility={d?.visibility ?? "public"}
            initialList={d?.list ?? null}
            initialError={d ? null : snap.error}
            onChanged={() => void snap.refresh()}
          />
        </>
      )}
    </SnapshotGate>
  );
}
