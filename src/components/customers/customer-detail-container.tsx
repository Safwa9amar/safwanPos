"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { CustomerDetailPageClient } from "@/components/customers/customer-detail-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useCustomerAlias, useCustomerDetail } from "@/hooks/use-money-data";
import { useRouteId } from "@/hooks/use-route-id";
import { useTranslation } from "@/hooks/use-translation";

/**
 * One customer, from this PC's copy. The id comes from the URL (`usePathname`), never from the page's
 * params: offline, this page may be served from another customer's cached shell.
 */
export function CustomerDetailContainer() {
  const { t } = useTranslation();
  const id = useRouteId("/customers");
  const detail = useCustomerDetail(id);
  const router = useRouter();
  const merged = useCustomerAlias(id);
  // The server merged this customer into an existing one: follow it.
  useEffect(() => {
    if (merged) router.replace(`/customers/${merged}`);
  }, [merged, router]);
  return (
    <DataGate loading={detail.loading} ready={detail.ready}>
      {detail.customer ? (
        <CustomerDetailPageClient initialCustomer={detail.customer} shopName={detail.shopName} />
      ) : (
        <div className="p-4">{t("sync.money.customerNotFound")}</div>
      )}
    </DataGate>
  );
}
