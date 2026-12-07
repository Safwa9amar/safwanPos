"use client";

import { InventoryPageClient } from "@/components/inventory/inventory-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useInventoryData } from "@/hooks/use-inventory-data";

/** The inventory list, from this PC's copy. */
export function InventoryPageData() {
  const { loading, ready, products, categories, showCost } = useInventoryData();
  return (
    <DataGate loading={loading} ready={ready}>
      <InventoryPageClient initialProducts={products} categories={categories} showCost={showCost} />
    </DataGate>
  );
}
