"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useTillData } from "@/hooks/use-till-data";
import { canHoldCosts } from "@/lib/offline/costs";
import { REPAIRS_REFS_KEY } from "@/lib/offline/repairs-data";
import { pendingCustomerIds } from "@/lib/offline/repairs-queue";
import { readSnapshotView } from "@/lib/offline/snapshots";
import type { IntakeCustomer } from "@/lib/offline/repairs-calls";
import type { StockProduct } from "@/components/repairs/repair-dialogs";

/**
 * What the repair forms pick from, read from THIS PC's copy (so they work offline and show customers / stock made on this till):
 * customers (with balance and credit limit), products in stock, and which customers were made here and not yet sent.
 * A product's last buy price is only held for the owner and managers; for others it shows as 0 and the form hides the hint.
 */
export function useRepairForms() {
  const { user } = useAuth();
  const { db } = useSync();
  const till = useTillData();
  const showCost = canHoldCosts(user?.posRole);
  const costs = useLiveQuery(async () => (db && showCost ? db.product_costs.toArray() : []), [db, showCost]);
  const pending = useLiveQuery(async () => (db ? [...(await pendingCustomerIds(db))] : []), [db]);

  const customers = useMemo<IntakeCustomer[]>(() => till.customers.map((c) => ({ id: c.id, name: c.name, phone: c.phone, balance: c.balance, creditLimit: c.creditLimit })), [till.customers]);
  const products = useMemo<StockProduct[]>(() => {
    const cost = new Map((costs ?? []).map((c) => [c.id, c.last_cost ?? 0]));
    return till.products
      .filter((p) => p.stock > 0)
      .map((p) => ({ id: p.id, name: p.name, price: p.price, stock: p.stock, lastCost: cost.get(p.id) ?? 0 }));
  }, [till.products, costs]);
  const pendingCustomers = useMemo(() => new Set(pending ?? []), [pending]);
  return { customers, products, pendingCustomers, ready: till.ready, showCost };
}

/** The provisional-reference map (`repairs.refs`), live. */
export function useRepairRefs(): Record<string, string> {
  const { db } = useSync();
  const { user } = useAuth();
  const role = user?.posRole ?? null;
  const view = useLiveQuery(async () => (db ? readSnapshotView<Record<string, string>>(db, REPAIRS_REFS_KEY, role) : null), [db, role]);
  return view?.data ?? EMPTY;
}
const EMPTY: Record<string, string> = {};
