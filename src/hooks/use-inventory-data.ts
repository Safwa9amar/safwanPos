"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { canHoldCosts } from "@/lib/offline/costs";
import { getMeta } from "@/lib/offline/db";
import { inventoryCategories, localToInventoryProduct } from "@/lib/offline/inventory-data";
import { useActor } from "@/hooks/use-permission";

/**
 * What the inventory screens show: this PC's products, costs (owner / manager only) and categories, live.
 * `ready` is false until the first full pull has landed.
 */
export function useInventoryData() {
  const { user } = useAuth();
  const { db } = useSync();
  const storeId = user?.storeId ?? "";
  const actor = useActor();
  const showCost = canHoldCosts(actor);

  const local = useLiveQuery(
    async () =>
      db
        ? {
            products: await db.products.toArray(),
            costs: showCost ? await db.product_costs.toArray() : [],
            categories: await db.categories.toArray(),
            synced: !!(await getMeta<string>(db, "cursor")),
          }
        : undefined,
    [db, showCost]
  );

  return useMemo(() => {
    if (!local) return { loading: true, ready: false, showCost, products: [], categories: [] };
    const costs = new Map(local.costs.map((c) => [c.id, c]));
    return {
      loading: false,
      ready: local.synced,
      showCost,
      products: local.products.map((p) => localToInventoryProduct(p, costs.get(p.id), storeId, showCost)).sort((a, b) => a.name.localeCompare(b.name)),
      categories: inventoryCategories(local.categories, local.products),
    };
  }, [local, storeId, showCost]);
}
