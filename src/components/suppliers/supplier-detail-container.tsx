"use client";

import { DataGate } from "@/components/offline/data-gate";
import { SupplierDetailPageClient } from "@/components/suppliers/supplier-detail-page-client";
import { useSupplierDetail } from "@/hooks/use-supplier-data";
import { useRouteId } from "@/hooks/use-route-id";
import { useTranslation } from "@/hooks/use-translation";

/**
 * One supplier, from this PC's copy. The id comes from the URL (`usePathname`), never from the page's params:
 * offline, this page may be served from another supplier's cached shell.
 */
export function SupplierDetailContainer() {
  const { t } = useTranslation();
  const id = useRouteId("/suppliers");
  const data = useSupplierDetail(id);
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      {data.supplier ? <SupplierDetailPageClient initialSupplier={data.supplier} allProducts={data.products} /> : <div className="p-4">{t("suppliers.local.notFound")}</div>}
    </DataGate>
  );
}
