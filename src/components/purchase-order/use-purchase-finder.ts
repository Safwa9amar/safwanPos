"use client";

import { canUseOnlineOnly } from "@/lib/offline/online-only-controls";
import { useEffect, useMemo, useRef, useState } from "react";

import { searchPurchaseProducts } from "@/app/suppliers/purchase-order-actions";
import { useSync } from "@/context/sync-context";
import { usePurchaseLocalCtx } from "@/hooks/use-supplier-data";
import type { LibraryHit, PurchaseProduct, PurchaseSource, UsualProduct } from "@/lib/blink/types/purchase-order";
import { localPurchaseProducts, usualList } from "@/lib/offline/po-finder";
import { detectIntent } from "@/lib/purchase-order/model";

const DEBOUNCE_MS = 250;

/**
 * Data behind the finder: usual products + low-stock suggestions (per supplier) and the search, all answered
 * from this PC's copy (products, held costs, the order history), so the screen works offline. Only the
 * Blink Library tab needs the internet: online it asks the server (debounced, stale answers dropped);
 * offline it is empty and `libraryOffline` is true so the screen can say why.
 */
export function usePurchaseFinder(supplierId: string, query: string, source: PurchaseSource) {
  const ctx = usePurchaseLocalCtx();
  const { state } = useSync();
  const online = canUseOnlineOnly(state.connectivity);
  const [library, setLibrary] = useState<LibraryHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);

  const intent = detectIntent(query);
  const q = intent.kind === "search" ? intent.q : "";
  const base = useMemo(() => (ctx ? { products: ctx.products, costs: ctx.costs, orders: ctx.orders, supplierId: supplierId || null } : null), [ctx, supplierId]);

  const usual = useMemo<UsualProduct[]>(() => (base && supplierId ? usualList({ ...base, supplierId }) : []), [base, supplierId]);
  const low = useMemo<PurchaseProduct[]>(() => (base && supplierId ? localPurchaseProducts({ ...base, query: "", tab: "low", limit: 12 }) : []), [base, supplierId]);
  const wantsList = !!supplierId && (source === "low" || q.length > 0);
  const products = useMemo<PurchaseProduct[]>(() => (base && wantsList ? localPurchaseProducts({ ...base, query: q, tab: source }) : []), [base, wantsList, q, source]);

  const wantsLibrary = source === "library" && !!supplierId && q.length > 0 && online;
  useEffect(() => {
    if (!wantsLibrary) {
      seq.current++;
      setLibrary([]);
      setLoading(false);
      setFailed(false);
      return;
    }
    const id = ++seq.current;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      const r = await searchPurchaseProducts(q, supplierId, "library");
      if (id !== seq.current) return;
      setLoading(false);
      setFailed(!!r.error);
      setLibrary(r.library ?? []);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [wantsLibrary, q, supplierId]);

  return { usual, low, products, library, loading, failed, query: q, libraryOffline: source === "library" && !online };
}
