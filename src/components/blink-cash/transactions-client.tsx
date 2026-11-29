"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import type { MoneyResult } from "@/app/blink-cash/actions";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useTranslation } from "@/hooks/use-translation";
import {
  TX_PERIODS,
  filterByPeriod,
  type DuesOverview,
  type TxPeriod,
} from "@/lib/blink/types/money";

import { DuesTxRow } from "./blink-cash-page-client";
import { LoadError, PageHeader } from "./shared";

export function TransactionsClient({ result }: { result: MoneyResult<DuesOverview> }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [period, setPeriod] = useState<TxPeriod>("all");

  const txs = useMemo(() => (result.ok ? result.data.transactions : []), [result]);
  const counts = useMemo(
    () => Object.fromEntries(TX_PERIODS.map((p) => [p, filterByPeriod(txs, p).length])) as Record<TxPeriod, number>,
    [txs]
  );
  const filtered = useMemo(() => filterByPeriod(txs, period), [txs, period]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
      <PageHeader title={t("money.tx_title")} backHref="/blink-cash" backLabel={t("money.back_to_cash")} />

      {!result.ok ? (
        <LoadError
          message={result.error}
          retryLabel={t("money.retry")}
          onRetry={() => startTransition(() => router.refresh())}
        />
      ) : (
        <>
          <Tabs value={period} onValueChange={(v) => setPeriod(v as TxPeriod)}>
            <TabsList className="h-auto flex-wrap">
              {TX_PERIODS.map((p) => (
                <TabsTrigger key={p} value={p}>
                  {t(`money.tx_period_${p}` as never)}
                  {counts[p] > 0 && (
                    <span className="ms-1.5 rounded-full bg-background/60 px-1.5 text-xs tabular-nums">
                      {counts[p]}
                    </span>
                  )}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <Card className="p-2">
            {filtered.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">{t("money.tx_empty")}</p>
            ) : (
              filtered.map((tx) => <DuesTxRow key={tx.id} tx={tx} />)
            )}
          </Card>
        </>
      )}
    </div>
  );
}
