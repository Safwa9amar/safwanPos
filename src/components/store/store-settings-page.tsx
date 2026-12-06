"use client";

import { useSearchParams } from "next/navigation";

import { getStore } from "@/app/store/actions";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { StoreLinks } from "@/components/riders/store-links";
import { StorePageClient } from "@/components/store/store-page-client";
import { SnapshotGate } from "@/components/stores/snapshot-states";
import { useSnapshot } from "@/hooks/use-snapshot";
import type { ApiMerchantStore } from "@/lib/blink/types/store";
import { ensureOk } from "@/lib/offline/snapshots";
import { STORE_SETTINGS_KEY } from "@/lib/offline/stores-snapshots";
import { parseStoreTab } from "@/lib/store-required-actions";

/**
 * Store settings of the till's store, offline-aware: the store is the `stores.store` snapshot. Reading works offline; every change
 * (info, hours, open now, delivery, documents, resubmit) goes to Blink and is online only.
 */
export function StoreSettingsPage() {
  const tab = parseStoreTab(useSearchParams().get("tab") ?? undefined);
  const snap = useSnapshot<ApiMerchantStore>(STORE_SETTINGS_KEY, async () => ensureOk(await getStore()).store, { minRole: "admin" });
  return (
    <SnapshotGate snap={snap}>
      {(store) => (
        <>
          <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} className="mx-auto mt-4 max-w-4xl" />
          <StorePageClient initialStore={store} initialError={store ? null : snap.error} initialTab={tab} onSaved={() => void snap.refresh()} />
          <StoreLinks />
        </>
      )}
    </SnapshotGate>
  );
}
