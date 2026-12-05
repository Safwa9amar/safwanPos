"use client";

import { useEffect, useRef, useState } from "react";

import { getUsualProducts, searchPurchaseProducts } from "@/app/suppliers/purchase-order-actions";
import type { LibraryHit, PurchaseProduct, PurchaseSource, UsualProduct } from "@/lib/blink/types/purchase-order";
import { detectIntent } from "@/lib/purchase-order/model";

const DEBOUNCE_MS = 250;

/**
 * Data behind the finder: usual products + low-stock suggestions (per supplier)
 * and the debounced unified search. A query that looks like a barcode is NOT
 * searched live (the scanner is about to press Enter); stale responses are dropped.
 */
export function usePurchaseFinder(supplierId: string, query: string, source: PurchaseSource) {
  const [usual, setUsual] = useState<UsualProduct[]>([]);
  const [low, setLow] = useState<PurchaseProduct[]>([]);
  const [products, setProducts] = useState<PurchaseProduct[]>([]);
  const [library, setLibrary] = useState<LibraryHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    setUsual([]);
    setLow([]);
    if (!supplierId) return;
    let live = true;
    void getUsualProducts(supplierId).then((r) => live && setUsual(r.products ?? []));
    void searchPurchaseProducts("", supplierId, "low", 12).then((r) => live && setLow(r.products ?? []));
    return () => {
      live = false;
    };
  }, [supplierId]);

  const intent = detectIntent(query);
  const q = intent.kind === "search" ? intent.q : "";
  const wantsList = !!supplierId && (source === "low" || q.length > 0);

  useEffect(() => {
    if (!wantsList) {
      seq.current++;
      setProducts([]);
      setLibrary([]);
      setLoading(false);
      setFailed(false);
      return;
    }
    const id = ++seq.current;
    setLoading(true);
    const timer = window.setTimeout(async () => {
      const r = await searchPurchaseProducts(q, supplierId, source);
      if (id !== seq.current) return;
      setLoading(false);
      setFailed(!!r.error);
      setProducts(r.products ?? []);
      setLibrary(r.library ?? []);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [wantsList, q, supplierId, source]);

  return { usual, low, products, library, loading, failed, query: q };
}
