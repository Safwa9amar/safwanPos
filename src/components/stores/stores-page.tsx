"use client";

import { useSearchParams } from "next/navigation";

import { getStoresPageData } from "@/app/stores/actions";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { SnapshotGate } from "@/components/stores/snapshot-states";
import { StoresPageClient } from "@/components/stores/stores-page-client";
import { useAuth } from "@/context/auth-context";
import { useSnapshot } from "@/hooks/use-snapshot";
import type { ApiOwnedStore } from "@/lib/blink/types/stores";
import { SnapshotFetchError } from "@/lib/offline/snapshots";
import { STORES_LIST_KEY, storeItemKey } from "@/lib/offline/stores-snapshots";

/**
 * My stores (owner only), offline-aware: the list is the `stores.list` snapshot (and each store is stored as `stores.item.<id>` so its
 * page opens offline too). Switching store and creating one stay online only (the session and the per-store database change).
 */
export function StoresPage() {
  const { user } = useAuth();
  const view = useSearchParams().get("view");
  const snap = useSnapshot<{ stores: ApiOwnedStore[] }>(
    STORES_LIST_KEY,
    async () => {
      const d = await getStoresPageData();
      if (d.error) throw new SnapshotFetchError(d.error, d.code);
      return { stores: d.stores };
    },
    // A list row is the whole store (the detail page shows the same fields): no extra requests.
    { minRole: "owner", prefetch: (d) => d.stores.map((s) => ({ key: storeItemKey(s.id), data: s })) }
  );

  return (
    <SnapshotGate snap={snap}>
      {(data) => (
        <>
          <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} className="mx-auto mt-4 max-w-6xl" />
          <StoresPageClient
            data={{ stores: data?.stores ?? [], currentId: user?.storeId ?? "", error: data ? undefined : (snap.error ?? undefined) }}
            initialView={view === "dashboard" ? "dashboard" : "stores"}
            onRetry={() => void snap.refresh()}
          />
        </>
      )}
    </SnapshotGate>
  );
}
