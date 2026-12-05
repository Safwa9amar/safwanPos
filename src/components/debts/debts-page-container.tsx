"use client";

import { DebtsPageClient } from "@/components/debts/debts-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useDebts } from "@/hooks/use-money-data";

/** Who owes the shop, aged, and what the shop owes its suppliers — computed on this PC. */
export function DebtsPageContainer() {
  const data = useDebts();
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      {data.overview && <DebtsPageClient overview={data.overview} />}
    </DataGate>
  );
}
