"use client";

import { DataGate } from "@/components/offline/data-gate";
import { PurchasesPageClient } from "@/components/purchases/purchases-page-client";
import { usePurchasesData } from "@/hooks/use-supplier-data";

/** The direct purchases, from this PC's copy. */
export function PurchasesContainer() {
  const data = usePurchasesData();
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      <PurchasesPageClient initialPurchases={data.purchases} allProducts={data.products} />
    </DataGate>
  );
}
