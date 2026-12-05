"use client";

import { CategoriesPageClient } from "@/components/inventory/categories-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useInventoryData } from "@/hooks/use-inventory-data";

/** The category list, from this PC's copy. */
export function CategoriesPageData() {
  const { loading, ready, categories } = useInventoryData();
  return (
    <DataGate loading={loading} ready={ready}>
      <CategoriesPageClient initialCategories={categories} />
    </DataGate>
  );
}
