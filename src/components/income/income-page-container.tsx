"use client";

import { IncomePageClient } from "@/components/income/income-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useFinanceData } from "@/hooks/use-money-data";

/** Other income, its categories and the people totals, from this PC's copy. */
export function IncomePageContainer() {
  const data = useFinanceData("income");
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      <IncomePageClient initialEntries={data.entries} initialCategories={data.categories} people={data.people} />
    </DataGate>
  );
}
