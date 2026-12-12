"use client";

import { trackFeature, type UsageFeature } from "@/lib/usage";
import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import type { InvoiceStatusRow } from "@/lib/invoice/list";
import { createInvoiceLocal, updateInvoiceLocal, type CreateInvoiceInput, type InvoiceFailure, type InvoiceResult, type UpdateInvoiceInput } from "@/lib/offline/invoice-writes";
import { findInvoiceSale, loadShopProfile } from "@/lib/offline/invoice-data";
import { isOfflineBlocked } from "@/lib/offline/offline-blocked";
import { pendingInvoiceIds } from "@/lib/offline/invoice-status";

const BLOCKED = { success: false, code: "offline_blocked" } as const;
export type InvoiceOpResult = InvoiceResult | typeof BLOCKED;
export type InvoiceOpFailure = InvoiceFailure | typeof BLOCKED;

/** The invoice writers bound to this PC's database and to who is acting (null until the database is open). */
export function useInvoiceOps() {
  const { db, syncNow } = useSync();
  const { user } = useAuth();
  const staffId = user?.staff?.id ?? null;
  const userName = user?.name ?? null;
  return useMemo(() => {
    if (!db) return null;
    const run = async (f: () => Promise<InvoiceResult>, key?: UsageFeature): Promise<InvoiceOpResult> => {
      try {
        const r = await f();
        if (r.success) { syncNow(); if (key) trackFeature(key); }
        return r;
      } catch (e) {
        if (isOfflineBlocked(e)) return BLOCKED;
        throw e;
      }
    };
    return {
      create: (input: Omit<CreateInvoiceInput, "createdByName">) => run(() => createInvoiceLocal(db, { ...input, createdByName: userName }, { staffId }), "invoice.create"),
      update: (id: string, input: UpdateInvoiceInput) => run(() => updateInvoiceLocal(db, id, input, { staffId })),
    };
  }, [db, syncNow, staffId, userName]);
}

/** The invoice of one sale (live), or null; `undefined` while loading. */
export function useInvoiceOfSale(saleId: string | null | undefined) {
  const { db } = useSync();
  return useLiveQuery(async () => (db && saleId ? ((await db.invoices.where("sale_id").equals(saleId).first()) ?? null) : undefined), [db, saleId]);
}

/** The shop header + settings (live). */
export function useShopProfile() {
  const { db } = useSync();
  return useLiveQuery(async () => (db ? await loadShopProfile(db) : undefined), [db]);
}

/** Every invoice with its sale (when this PC has it) and whether it still waits to be sent. */
export function useInvoicesList(): { loading: boolean; rows: InvoiceStatusRow[] } {
  const { db } = useSync();
  const data = useLiveQuery(async () => {
    if (!db) return undefined;
    const invoices = await db.invoices.toArray();
    const waiting = await pendingInvoiceIds(db);
    const rows: InvoiceStatusRow[] = [];
    for (const invoice of invoices) rows.push({ invoice, sale: await findInvoiceSale(db, invoice.sale_id), waiting: waiting.has(invoice.id) });
    return rows;
  }, [db]);
  return { loading: data === undefined, rows: data ?? [] };
}
