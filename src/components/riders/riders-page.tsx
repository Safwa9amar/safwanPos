"use client";

import { SavedDataNote } from "@/components/offline/saved-data-note";
import { RidersPageClient } from "@/components/riders/riders-page-client";
import { SnapshotGate } from "@/components/stores/snapshot-states";
import { useSnapshot } from "@/hooks/use-snapshot";
import type { ApiStoreDriver } from "@/lib/blink/types/riders";
import { loadStoreRiders } from "@/lib/offline/stores-loaders";
import { STORE_RIDERS_KEY } from "@/lib/offline/stores-snapshots";

/** Manage Riders (owner / manager), offline-aware: the store's drivers are the `stores.riders` snapshot; every rider action is online only. */
export function RidersPage() {
  const snap = useSnapshot<ApiStoreDriver[]>(STORE_RIDERS_KEY, loadStoreRiders, { minRole: "perm:online_manage" });
  return (
    <SnapshotGate snap={snap}>
      {(drivers) => (
        <>
          <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} className="mx-auto mt-4 max-w-3xl" />
          <RidersPageClient initialDrivers={drivers ?? []} initialError={drivers ? null : snap.error} onChanged={() => void snap.refresh()} />
        </>
      )}
    </SnapshotGate>
  );
}
