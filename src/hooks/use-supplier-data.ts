"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { canHoldCosts } from "@/lib/offline/costs";
import { NEEDS_RESYNC, getMeta, type PosLocalDb } from "@/lib/offline/db";
import { directPurchasesView, productOptions, supplierDetail, suppliersOverview, suppliersView } from "@/lib/offline/supplier-data";
import { useActor } from "@/hooks/use-permission";

/*
 * What the supplier and purchase screens read: this PC's copy, live (a screen updates the moment a write is
 * saved or a pull lands). `ready` is false until the first full download has filled the supplier tables
 * (also after a database upgrade, until the engine's next round has replaced the copy).
 */

/** True once the first sync landed AND no full download is still owed (the supplier tables are filled by it). */
/**
 * Ready once a copy exists. A pending `needsResync` alone does not make the copy "not ready" (it stays readable until the
 * swap), except right after the upgrade that added the supplier tables: those are still empty, so wait for the download.
 */
export const syncedOf = async (db: PosLocalDb) => !!(await getMeta<string>(db, "cursor")) && (!(await getMeta<boolean>(db, NEEDS_RESYNC)) || (await db.suppliers.count()) > 0);

/** The suppliers list, with what is owed in all, this month's orders and payments, and each supplier's last order. */
export function useSuppliersData() {
  const { db } = useSync();
  const local = useLiveQuery(
    async () => (db ? { rows: await db.suppliers.toArray(), orders: await db.purchase_orders.toArray(), payments: await db.supplier_payments.toArray(), synced: await syncedOf(db) } : undefined),
    [db]
  );
  return useMemo(() => {
    if (!local) return { loading: true, ready: false, suppliers: [], overview: suppliersOverview([], [], [], new Date()) };
    const suppliers = suppliersView(local.rows);
    return { loading: false, ready: local.synced, suppliers, overview: suppliersOverview(suppliers, local.orders, local.payments, new Date()) };
  }, [local]);
}

/** One supplier with its orders, payments and credits, and the product picker the order and receive dialogs use. */
export function useSupplierDetail(id: string | null) {
  const { db } = useSync();
  const { user } = useAuth();
  const actor = useActor();
  const showCost = canHoldCosts(actor);
  const local = useLiveQuery(
    async () =>
      db && id
        ? {
            synced: await syncedOf(db),
            supplier: (await db.suppliers.get(id)) ?? null,
            orders: await db.purchase_orders.where("supplier_id").equals(id).toArray(),
            allOrders: await db.purchase_orders.toArray(),
            payments: await db.supplier_payments.where("supplier_id").equals(id).toArray(),
            credits: await db.supplier_credits.where("supplier_id").equals(id).toArray(),
            products: await db.products.toArray(),
            costs: showCost ? await db.product_costs.toArray() : [],
          }
        : undefined,
    [db, id, showCost]
  );
  return useMemo(() => {
    if (!local) return { loading: true, ready: false, notFound: false, supplier: null, products: [] };
    if (!local.supplier) return { loading: false, ready: local.synced, notFound: local.synced, supplier: null, products: [] };
    return {
      loading: false,
      ready: local.synced,
      notFound: false,
      supplier: supplierDetail(local.supplier, local.orders, local.payments, local.credits),
      products: productOptions(local.products, local.costs, local.allOrders, showCost),
    };
  }, [local, showCost]);
}

/** The direct purchases and the product picker. */
export function usePurchasesData() {
  const { db } = useSync();
  const { user } = useAuth();
  const actor = useActor();
  const showCost = canHoldCosts(actor);
  const local = useLiveQuery(
    async () =>
      db
        ? {
            synced: await syncedOf(db),
            purchases: await db.direct_purchases.toArray(),
            products: await db.products.toArray(),
            costs: showCost ? await db.product_costs.toArray() : [],
            orders: await db.purchase_orders.toArray(),
          }
        : undefined,
    [db, showCost]
  );
  return useMemo(() => {
    if (!local) return { loading: true, ready: false, purchases: [], products: [] };
    return { loading: false, ready: local.synced, purchases: directPurchasesView(local.purchases), products: productOptions(local.products, local.costs, local.orders, showCost) };
  }, [local, showCost]);
}

/** What the new-purchase-order screen searches: products, held costs and the order history (all local). */
export function usePurchaseLocalCtx() {
  const { db } = useSync();
  const { user } = useAuth();
  const actor = useActor();
  const showCost = canHoldCosts(actor);
  return useLiveQuery(
    async () => (db ? { products: await db.products.toArray(), costs: showCost ? await db.product_costs.toArray() : [], orders: await db.purchase_orders.toArray(), suppliers: await db.suppliers.toArray(), synced: await syncedOf(db) } : undefined),
    [db, showCost]
  );
}
