"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import { CustomerStatement } from "@/components/debts/customer-statement";
import { DataGate } from "@/components/offline/data-gate";
import { useCustomerAlias, useStatement } from "@/hooks/use-money-data";
import { useRouteId } from "@/hooks/use-route-id";
import { useTranslation } from "@/hooks/use-translation";

/** The printable account statement, built on this PC. `?from=YYYY-MM-DD&to=…` narrows it. */
export function CustomerStatementContainer() {
  const { t } = useTranslation();
  const id = useRouteId("/customers");
  const params = useSearchParams();
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const data = useStatement(id, from, to);
  const router = useRouter();
  const merged = useCustomerAlias(id);
  useEffect(() => {
    if (merged) router.replace(`/customers/${merged}/statement${params.toString() ? `?${params.toString()}` : ""}`);
  }, [merged, router, params]);
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      {data.customer && data.statement ? (
        <CustomerStatement customer={data.customer} statement={data.statement} from={from} to={to} />
      ) : (
        <div className="p-4">{t("sync.money.customerNotFound")}</div>
      )}
    </DataGate>
  );
}
