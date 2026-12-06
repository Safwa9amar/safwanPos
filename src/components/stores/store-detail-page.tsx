"use client";

import { getOwnedStore } from "@/app/stores/actions";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { SnapshotGate } from "@/components/stores/snapshot-states";
import { StoreDetailClient } from "@/components/stores/store-detail-client";
import { StoreDetailError } from "@/components/stores/store-detail-error";
import { useAuth } from "@/context/auth-context";
import { useRouteId } from "@/hooks/use-route-id";
import { useSnapshot } from "@/hooks/use-snapshot";
import type { ApiOwnedStore } from "@/lib/blink/types/stores";
import { ensureOk } from "@/lib/offline/snapshots";
import { storeItemKey } from "@/lib/offline/stores-snapshots";

/** One store of the owner. Thin item page: the id comes from the URL, the store from its snapshot (prefetched by `/stores`). */
export function StoreDetailPage() {
  const id = useRouteId("/stores");
  const { user } = useAuth();
  const snap = useSnapshot<ApiOwnedStore>(id ? storeItemKey(id) : null, async () => ensureOk(await getOwnedStore(id!)).store, { minRole: "owner" });

  return (
    <SnapshotGate snap={snap} waiting={!id}>
      {(store) =>
        store ? (
          <>
            <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} className="mx-auto mt-4 max-w-4xl" />
            <StoreDetailClient store={store} currentId={user?.storeId ?? ""} />
          </>
        ) : (
          <StoreDetailError message={snap.error ?? ""} />
        )
      }
    </SnapshotGate>
  );
}
