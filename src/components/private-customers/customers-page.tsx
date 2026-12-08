"use client";

import { SavedDataNote } from "@/components/offline/saved-data-note";
import { CustomersPageClient } from "@/components/private-customers/customers-page-client";
import { SnapshotGate } from "@/components/stores/snapshot-states";
import { useSnapshot } from "@/hooks/use-snapshot";
import { loadStoreCustomers, type CustomersSnapshot } from "@/lib/offline/stores-loaders";
import { STORE_CUSTOMERS_KEY } from "@/lib/offline/stores-snapshots";

/** My Customers (owner / manager), offline-aware: the store's visibility and the first page of customers are one snapshot. */
export function CustomersPage() {
  const snap = useSnapshot<CustomersSnapshot>(
    STORE_CUSTOMERS_KEY,
    loadStoreCustomers,
    { minRole: "perm:online_manage" }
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
