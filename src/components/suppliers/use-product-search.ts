"use client";

import { useMemo, useState } from "react";

import type { ProductOption } from "@/lib/blink/types/suppliers";
import { normalizeSearch } from "@/lib/search-normalize";

/**
 * Product picker data: every product of this PC's copy until the user types, then a name / barcode filter of
 * the same list (no server call, so it works offline).
 */
export function useProductSearch(initial: ProductOption[]) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => {
    const q = normalizeSearch(query.trim());
    if (!q) return initial;
    return initial.filter((p) => normalizeSearch(p.name).includes(q) || p.barcode.includes(query.trim())).slice(0, 50);
  }, [initial, query]);
  return { query, setQuery, results };
}
