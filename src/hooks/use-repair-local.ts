"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useTillData } from "@/hooks/use-till-data";
import { canHoldCosts } from "@/lib/offline/costs";
import { REPAIRS_REFS_KEY, listRowFromDetail, repairItemKey, type RepairDetailWire, type RepairListRowWire } from "@/lib/offline/repairs-data";
import { pendingCustomerIds } from "@/lib/offline/repairs-queue";
import { refusedOpsOfTicket, ticketsWithWaitingChanges } from "@/lib/offline/repairs-tickets";
import type { OutboxOp } from "@/lib/offline/types";
import { readSnapshotView } from "@/lib/offline/snapshots";
import type { IntakeCustomer } from "@/lib/offline/repairs-calls";
import type { StockProduct } from "@/components/repairs/repair-dialogs";
import { useActor } from "@/hooks/use-permission";

/**
 * What the repair forms pick from, read from THIS PC's copy (so they work offline and show customers / stock made on this till):
 * customers (with balance and credit limit), products in stock, and which customers were made here and not yet sent.
 * A product's last buy price is only held for the owner and managers; for others it shows as 0 and the form hides the hint.
 */
export function useRepairForms() {
  const { user } = useAuth();
  const { db } = useSync();
  const till = useTillData();
  const actor = useActor();
  const showCost = canHoldCosts(actor);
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
  const role = useActor();
  const view = useLiveQuery(async () => (db ? readSnapshotView<Record<string, string>>(db, REPAIRS_REFS_KEY, role) : null), [db, role]);
  return view?.data ?? EMPTY;
}
const EMPTY: Record<string, string> = {};

const NONE: OutboxOp[] = [];
/**
 * Changes about this ticket that Blink refused (live): a ticket made on this till whose creation was refused is shown as "not saved to
 * Blink" and takes no more actions; a refused edit / part / payment is listed on the ticket with the reason.
 */
export function useRefusedOps(ticketId: string | null): OutboxOp[] {
  const { db } = useSync();
  return useLiveQuery(async () => (db && ticketId ? refusedOpsOfTicket(db, ticketId) : NONE), [db, ticketId]) ?? NONE;
}

const NO_ROWS = new Map<string, RepairListRowWire>();
/**
 * List rows recomputed from the ticket's own saved copy (with its waiting changes on top), for the tickets that have a waiting change.
 * The list's own patches carry whole `parts` / `payments` arrays built when the change was made, so after another waiting change was
 * cancelled or refused the row's balance would be wrong; the ticket page's per-line patches are always right, so the row is derived
 * from them. A ticket only known from the list (partial) keeps its row.
 */
export function useListRowOverrides(): Map<string, RepairListRowWire> {
  const { db } = useSync();
  const { user } = useAuth();
  const role = useActor();
  return (
    useLiveQuery(async () => {
      if (!db) return NO_ROWS;
      const out = new Map<string, RepairListRowWire>();
      for (const id of await ticketsWithWaitingChanges(db)) {
        const view = await readSnapshotView<RepairDetailWire>(db, repairItemKey(id), role);
        if (view && !view.data.partial && !view.data.deleted) out.set(id, listRowFromDetail(view.data));
      }
      return out;
    }, [db, role]) ?? NO_ROWS
  );
}
