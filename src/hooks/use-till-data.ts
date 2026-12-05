"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { toSellablePack } from "@/lib/blink/types/sales";
import { getMeta } from "@/lib/offline/db";
import { categoriesOf, localToCustomer, localToProduct } from "@/lib/offline/till-data";

/**
 * What the till sells from: this PC's copy of the store's products, packs and customers, live.
 * `ready` is false until the first sync has filled it (a till must connect once before it can sell).
 */
export function useTillData() {
  const { user } = useAuth();
  const { db } = useSync();
  const storeId = user?.storeId ?? "";

  const local = useLiveQuery(
    async () =>
      db
        ? {
            products: await db.products.toArray(),
            customers: await db.customers.toArray(),
            packs: await db.packs.toArray(),
            synced: !!(await getMeta<string>(db, "cursor")),
          }
        : undefined,
    [db]
  );

  return useMemo(() => {
    if (!local) return { ready: false, loading: true, products: [], categories: [], customers: [], packs: [] };
    return {
      ready: local.synced,
      loading: false,
      products: local.products.map((p) => localToProduct(p, storeId)).sort((a, b) => a.name.localeCompare(b.name)),
      categories: categoriesOf(local.products),
      customers: local.customers.map(localToCustomer).sort((a, b) => a.name.localeCompare(b.name)),
      packs: local.packs.map(toSellablePack),
    };
  }, [local, storeId]);
}
