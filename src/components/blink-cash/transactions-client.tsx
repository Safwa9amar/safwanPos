"use client";

import { useMemo, useState } from "react";

import { NotSavedYet } from "@/components/offline/saved-data-note";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { AsOfNote } from "@/components/services/as-of-note";
import { ServicesLoading } from "@/components/services/skeleton";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDues } from "@/hooks/use-services-data";
import { useTranslation } from "@/hooks/use-translation";
import { TX_PERIODS, filterByPeriod, type DuesTransaction, type TxPeriod } from "@/lib/blink/types/money";

import { DuesTxRow } from "./blink-cash-page-client";
import { LoadError, PageHeader } from "./shared";

const NO_TXS: DuesTransaction[] = [];

export function TransactionsClient() {
  const { t } = useTranslation();
  const dues = useDues();
  const [period, setPeriod] = useState<TxPeriod>("all");

  const txs = dues.data?.transactions ?? NO_TXS;
  const counts = useMemo(
    () => Object.fromEntries(TX_PERIODS.map((p) => [p, filterByPeriod(txs, p).length])) as Record<TxPeriod, number>,
    [txs]
  );
  const filtered = useMemo(() => filterByPeriod(txs, period), [txs, period]);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
      <PageHeader title={t("money.tx_title")} backHref="/blink-cash" backLabel={t("money.back_to_cash")} />

      {dues.loading ? (
        <ServicesLoading />
      ) : !dues.data ? (
        dues.notSaved ? (
          <NotSavedYet onRetry={() => void dues.refresh()} />
        ) : (
          <LoadError message={t("money.load_error")} retryLabel={t("money.retry")} onRetry={() => void dues.refresh()} />
        )
      ) : (
        <>
          <SavedDataNote savedAt={dues.savedAt} fromCache={dues.fromCache} />
          {/* The statuses and amounts below are as of the saved copy; the today / week / month filter runs on this PC's clock. */}
          <AsOfNote savedAt={dues.savedAt} fromCache={dues.fromCache} kind="status" />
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
          {dues.data.paymentsTotal != null && dues.data.paymentsTotal > txs.length && (
            <p className="text-xs text-muted-foreground" role="note">
              {t("money.tx_latest_only", { shown: txs.length, total: dues.data.paymentsTotal })}
            </p>
          )}
          <Card className="p-2">
            {filtered.length === 0 ? (
              <p className="empty-text py-10 text-center text-sm text-muted-foreground">{t("money.tx_empty")}</p>
            ) : (
              filtered.map((tx) => <DuesTxRow key={tx.id} tx={tx} />)
            )}
          </Card>
        </>
      )}
    </div>
  );
}
