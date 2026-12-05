"use client";

import { CustomersPageClient } from "@/components/customers/customers-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useCustomersData } from "@/hooks/use-money-data";

/** The customer list, from this PC's copy. */
export function CustomersPageContainer() {
  const data = useCustomersData();
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      <CustomersPageClient initialCustomers={data.customers} totalDebt={data.totalDebt} />
    </DataGate>
  );
}
