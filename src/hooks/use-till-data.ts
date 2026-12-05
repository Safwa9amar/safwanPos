"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { toSellablePack } from "@/lib/blink/types/sales";
import { getMeta } from "@/lib/offline/db";
import { categoriesOf, localToCustomer, localToProduct } from "@/lib/offline/till-data";
import type { LocalProduct } from "@/lib/offline/types";

const sameProduct = (a: LocalProduct, b: LocalProduct) =>
  a.updated_at === b.updated_at &&
  a.stock === b.stock &&
  a.price === b.price &&
  a.title === b.title &&
  a.image === b.image &&
  a.category === b.category &&
  a.min_stock === b.min_stock &&
  a.sale_unit === b.sale_unit &&
  a.barcodes.join("|") === b.barcodes.join("|");

type View = ReturnType<typeof localToProduct>;
/** Last view built per product (module level: shared by every consumer, never read during render as a ref). */
const viewCache = new Map<string, { src: LocalProduct; view: View }>();

/** A product that did not change keeps its view object, so memoised cards do not re-render after a sync. */
function stableViews(rows: LocalProduct[], storeId: string): View[] {
  const seen = new Set<string>();
  const views = rows.map((p) => {
    const key = `${storeId}:${p.id}`;
    seen.add(key);
    const hit = viewCache.get(key);
    if (hit && sameProduct(hit.src, p)) return hit.view;
    const view = localToProduct(p, storeId);
    viewCache.set(key, { src: p, view });
    return view;
  });
  for (const key of viewCache.keys()) if (!seen.has(key)) viewCache.delete(key);
  return views;
}

/**
 * What the till sells from: this PC's copy of the store's products, packs and customers, live.
 * `ready` is false until the first sync has filled it (a till must connect once before it can sell).
 * `dbError` = this browser cannot keep the till's data at all.
 */
export function useTillData() {
  const { user } = useAuth();
  const { db, dbError } = useSync();
  const storeId = user?.storeId ?? "";

  // Separate queries: the cursor changes on every sync round and must not rebuild the product list.
  const rawProducts = useLiveQuery(async () => (db ? db.products.toArray() : undefined), [db]);
  const rawCustomers = useLiveQuery(async () => (db ? db.customers.toArray() : undefined), [db]);
  const rawPacks = useLiveQuery(async () => (db ? db.packs.toArray() : undefined), [db]);
  const synced = useLiveQuery(async () => (db ? !!(await getMeta<string>(db, "cursor")) : undefined), [db]);

  // A product that did not change keeps its object, so memoised cards do not re-render after a sync.
  const products = useMemo(() => {
    if (!rawProducts) return undefined;
    const views = stableViews(rawProducts, storeId);
    return views.sort((a, b) => a.name.localeCompare(b.name));
  }, [rawProducts, storeId]);
  const categories = useMemo(() => (rawProducts ? categoriesOf(rawProducts) : []), [rawProducts]);
  const customers = useMemo(() => (rawCustomers ?? []).map(localToCustomer).sort((a, b) => a.name.localeCompare(b.name)), [rawCustomers]);
  const packs = useMemo(() => (rawPacks ?? []).map(toSellablePack), [rawPacks]);

  const loading = !dbError && (!db || products === undefined || rawCustomers === undefined || rawPacks === undefined || synced === undefined);
  return useMemo(
    () => ({ ready: !!synced, loading, dbError, products: products ?? [], categories, customers, packs }),
    [synced, loading, dbError, products, categories, customers, packs]
  );
}
