"use client";

import { useSearchParams } from "next/navigation";

import { DataGate } from "@/components/offline/data-gate";
import { PurchaseOrderScreen } from "@/components/purchase-order/purchase-order-screen";
import { usePurchaseLocalCtx } from "@/hooks/use-supplier-data";
import { suppliersView } from "@/lib/offline/supplier-data";

/** The new-purchase-order screen on this PC's data. The supplier to start with comes from `?supplier=`. */
export function PurchaseOrderContainer() {
  const ctx = usePurchaseLocalCtx();
  const supplier = useSearchParams().get("supplier") ?? undefined;
  return (
    <DataGate loading={!ctx} ready={!!ctx?.synced}>
      {ctx && <PurchaseOrderScreen initialSuppliers={suppliersView(ctx.suppliers)} initialSupplierId={supplier} />}
    </DataGate>
  );
}
