"use client";

import { ExpensesPageClient } from "@/components/expenses/expenses-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useFinanceData } from "@/hooks/use-money-data";

/** Expenses, their categories and the people totals, from this PC's copy. */
export function ExpensesPageContainer() {
  const data = useFinanceData("expense");
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      <ExpensesPageClient initialExpenses={data.expenses} initialCategories={data.categories} people={data.people} />
    </DataGate>
  );
}
