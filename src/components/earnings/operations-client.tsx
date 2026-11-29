"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

import type { EarningsResult } from "@/app/earnings/actions";
import { LoadError, PageHeader } from "@/components/blink-cash/shared";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import {
  OP_STATUS_FILTERS,
  OP_TYPE_FILTERS,
  earningsSearchString,
  filterOperations,
  operationTotals,
  type EarningsQuery,
  type OpStatusFilter,
  type OpTypeFilter,
} from "@/lib/blink/types/money";

import { EarningsFilters } from "./earnings-filters";
import { OperationRow } from "./shared";

export function OperationsClient({
  result,
  query,
  stores,
}: {
  result: EarningsResult;
  query: EarningsQuery;
  stores: { id: string; name: string }[];
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [type, setType] = useState<OpTypeFilter>("all");
  const [status, setStatus] = useState<OpStatusFilter>("all");
  const [text, setText] = useState("");

  const ops = useMemo(() => (result.ok ? result.data.operations : []), [result]);
  const base = useMemo(() => filterOperations(ops, { type: "all", status, query: text }), [ops, status, text]);
  const visible = useMemo(() => filterOperations(base, { type, status: "all", query: "" }), [base, type]);
  const totals = useMemo(() => operationTotals(visible), [visible]);
  const count = (tp: OpTypeFilter) => filterOperations(base, { type: tp, status: "all", query: "" }).length;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-6">
      <PageHeader
        title={t("money.earn_ops_title")}
        backHref={`/earnings${earningsSearchString(query)}`}
        backLabel={t("money.earn_title")}
      />
      <EarningsFilters query={query} stores={stores} />

      {!result.ok ? (
        <LoadError
          message={result.error}
          retryLabel={t("money.earn_retry")}
          onRetry={() => startTransition(() => router.refresh())}
        />
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-[14rem] flex-1">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t("money.earn_ops_search")}
                className="ps-9"
                aria-label={t("money.earn_ops_search")}
              />
            </div>
            <Select value={status} onValueChange={(v) => setStatus(v as OpStatusFilter)}>
              <SelectTrigger className="w-44 rounded-full" aria-label={t("money.earn_ops_filter_status")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OP_STATUS_FILTERS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(`money.earn_status_${s}` as never)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Tabs value={type} onValueChange={(v) => setType(v as OpTypeFilter)}>
            <TabsList className="h-auto flex-wrap">
              {OP_TYPE_FILTERS.map((tp) => (
                <TabsTrigger key={tp} value={tp}>
                  {t(`money.earn_type_${tp}` as never)}
                  <span className="ms-1.5 rounded-full bg-background/60 px-1.5 text-xs tabular-nums">
                    {count(tp)}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
            <span>
              {t("money.earn_ops_credit")}:{" "}
              <b className="text-success tabular-nums">{formatCurrency(totals.credit)}</b>
            </span>
            <span>
              {t("money.earn_ops_debit")}:{" "}
              <b className="text-destructive tabular-nums">{formatCurrency(totals.debit)}</b>
            </span>
            <span>
              {t("money.earn_ops_net")}: <b className="text-foreground tabular-nums">{formatCurrency(totals.net)}</b>
            </span>
          </div>

          <Card className="p-2">
            {visible.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">{t("money.earn_ops_empty")}</p>
            ) : (
              visible.map((op) => <OperationRow key={op.id} op={op} query={query} />)
            )}
          </Card>
        </>
      )}
    </div>
  );
}
