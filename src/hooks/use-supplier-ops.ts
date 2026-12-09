"use client";

import { trackFeature, type UsageFeature } from "@/lib/usage";
import { useMemo } from "react";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { isOfflineBlocked } from "@/lib/offline/offline-blocked";
import {
  createDirectPurchaseLocal, createPurchaseOrderLocal, deleteDirectPurchaseLocal, deletePurchaseOrderLocal, receivePurchaseOrderLocal,
} from "@/lib/offline/purchase-ops";
import {
  addSupplierPaymentLocal, createSupplierLocal, deleteSupplierLocal, deleteSupplierPaymentLocal, updateSupplierLocal, updateSupplierPaymentLocal,
} from "@/lib/offline/supplier-ops";
import type { SupplierFailure } from "@/lib/offline/supplier-types";

/** A write refused because this till has been offline for too long (nothing was saved). */
const BLOCKED = { success: false, code: "offline_blocked" } as const;
export type OpsFailure = SupplierFailure | typeof BLOCKED;

/**
 * The supplier and purchase writers bound to this PC's database and to who is acting. null until the database
 * is open. A successful write also asks the engine to send; an offline-blocked refusal becomes a normal failure.
 */
export function useSupplierOps() {
  const { db, syncNow } = useSync();
  const { user } = useAuth();
  const staffId = user?.staff?.id ?? null;
  return useMemo(() => {
    if (!db) return null;
    const who = { staffId };
    const run = async <T extends { success: boolean }>(f: () => Promise<T>, key?: UsageFeature): Promise<T | typeof BLOCKED> => {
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
      createSupplier: (form: Parameters<typeof createSupplierLocal>[1]) => run(() => createSupplierLocal(db, form, who)),
      updateSupplier: (id: string, form: Parameters<typeof updateSupplierLocal>[2]) => run(() => updateSupplierLocal(db, id, form, who)),
      deleteSupplier: (id: string) => run(() => deleteSupplierLocal(db, id, who)),
      addPayment: (supplierId: string, amount: number, notes: string | null) => run(() => addSupplierPaymentLocal(db, supplierId, amount, notes, who), "supplier.payment"),
      updatePayment: (paymentId: string, amount: number, notes: string | null) => run(() => updateSupplierPaymentLocal(db, paymentId, amount, notes, who)),
      deletePayment: (paymentId: string) => run(() => deleteSupplierPaymentLocal(db, paymentId, who)),
      createPurchaseOrder: (input: Parameters<typeof createPurchaseOrderLocal>[1]) => run(() => createPurchaseOrderLocal(db, input, who), "purchase_order.save"),
      receivePurchaseOrder: (poId: string, lines: Parameters<typeof receivePurchaseOrderLocal>[2]) => run(() => receivePurchaseOrderLocal(db, poId, lines, who)),
      deletePurchaseOrder: (poId: string) => run(() => deletePurchaseOrderLocal(db, poId, who)),
      createDirectPurchase: (input: Parameters<typeof createDirectPurchaseLocal>[1]) => run(() => createDirectPurchaseLocal(db, input, who)),
      deleteDirectPurchase: (id: string) => run(() => deleteDirectPurchaseLocal(db, id, who)),
    };
  }, [db, staffId, syncNow]);
}
