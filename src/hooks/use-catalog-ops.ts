"use client";

import { trackFeature, type UsageFeature } from "@/lib/usage";
import { useMemo } from "react";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import {
  adjustStockLocal, createProductLocal, deleteCategoryLocal, deleteProductsLocal, saveCategoryLocal, updateProductLocal,
  type AdjustBody, type ProductForm, type SaveFailure,
} from "@/lib/offline/catalog-ops";
import { isOfflineBlocked } from "@/lib/offline/offline-blocked";
import { useActor } from "@/hooks/use-permission";

/** A write refused because this till has been offline for too long (nothing was saved). */
const BLOCKED: SaveFailure = { success: false, code: "offline_blocked" };

/**
 * The catalog writers bound to this PC's database and to who is acting. null until the database is open.
 * Each successful write also asks the engine to send, and an offline-blocked refusal becomes a normal failure.
 */
export function useCatalogOps() {
  const { db, syncNow } = useSync();
  const { user } = useAuth();
  const staffId = user?.staff?.id ?? null;
  const role = useActor();
  return useMemo(() => {
    if (!db) return null;
    const who = { staffId, role };
    const run = async <T extends { success?: boolean }>(f: () => Promise<T>, key?: UsageFeature): Promise<T | SaveFailure> => {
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
      createProduct: (f: ProductForm) => run(() => createProductLocal(db, f, who), "product.create"),
      updateProduct: (id: string, f: ProductForm) => run(() => updateProductLocal(db, id, f, who), "product.edit"),
      deleteProducts: (ids: string[]) => run(() => deleteProductsLocal(db, ids, who)),
      adjustStock: async (id: string, b: AdjustBody): Promise<{ data: { stock: number } } | { error: string }> => {
        try {
          const r = await adjustStockLocal(db, id, b, who);
          if ("data" in r) syncNow();
          return r;
        } catch (e) {
          if (isOfflineBlocked(e)) return { error: "offline_blocked" };
          throw e;
        }
      },
      saveCategory: (name: string, renameFrom?: string) => run(() => saveCategoryLocal(db, { name, renameFrom }, who)),
      deleteCategory: (name: string) => run(() => deleteCategoryLocal(db, name, who)),
    };
  }, [db, staffId, role, syncNow]);
}
