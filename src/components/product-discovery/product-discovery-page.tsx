"use client";

import { getCategories } from "@/app/inventory/actions";
import { ProductDiscoveryClient } from "@/components/product-discovery/product-discovery-client";
import { SnapshotGate } from "@/components/stores/snapshot-states";
import { useSnapshot } from "@/hooks/use-snapshot";
import { ensureOk } from "@/lib/offline/snapshots";
import { LIBRARY_CATEGORIES_KEY } from "@/lib/offline/stores-snapshots";
import type { Category } from "@/types";

/**
 * Product discovery (the Blink Library), offline-aware: the store's categories are a snapshot, the last library search is kept by the
 * browser itself. Adding to the store needs the internet (the server copies the library item).
 */
export function ProductDiscoveryPage() {
  // "all": the middleware lets every role open this page (the library actions themselves need a manager, as before).
  const snap = useSnapshot<Category[]>(LIBRARY_CATEGORIES_KEY, async () => ensureOk(await getCategories()).categories ?? [], { minRole: "all" });
  return (
    <SnapshotGate snap={snap}>
      {(categories) =>
        categories ? (
          <ProductDiscoveryClient categories={categories} />
        ) : (
          <div className="p-4">Error loading categories: {snap.error}</div>
        )
      }
    </SnapshotGate>
  );
}
