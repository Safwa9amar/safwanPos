"use client";

import { DataGate } from "@/components/offline/data-gate";
import { StockCountClient } from "@/components/inventory/count/stock-count-client";
import { useInventoryData } from "@/hooks/use-inventory-data";

/** The stock count, from this PC's copy of the products. */
export function StockCountPageData() {
  const { loading, ready, products, categories } = useInventoryData();
  return (
    <DataGate loading={loading} ready={ready}>
      <StockCountClient products={products} categories={categories.map((c) => c.name)} />
    </DataGate>
  );
}
