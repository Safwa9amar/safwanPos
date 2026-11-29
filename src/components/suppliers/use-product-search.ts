"use client";

import { useEffect, useState } from "react";

import { getProductOptions } from "@/app/suppliers/actions";
import type { ProductOption } from "@/lib/blink/types/suppliers";

/**
 * Product picker data: the initial list until the user types, then a debounced
 * server-side search (name + barcode) of the Blink store's products.
 */
export function useProductSearch(initial: ProductOption[]) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ProductOption[]>([]);

  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const res = await getProductOptions(q);
      if (!cancelled && res.products) setFound(res.products);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  return { query, setQuery, results: query.trim() ? found : initial };
}
