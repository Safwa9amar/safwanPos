"use client";

import { SuppliersPageClient } from "@/components/suppliers/suppliers-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useSuppliersData } from "@/hooks/use-supplier-data";

/** The suppliers list, from this PC's copy. */
export function SuppliersContainer() {
  const data = useSuppliersData();
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      <SuppliersPageClient initialSuppliers={data.suppliers} overview={data.overview} />
    </DataGate>
  );
}
