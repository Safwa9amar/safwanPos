"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Eye, EyeOff, Monitor, RefreshCw, TrendingUp } from "lucide-react";

import type { EarningsResult } from "@/app/earnings/actions";
import { LoadError, PageHeader } from "@/components/blink-cash/shared";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import {
  earningsSearchString,
  type ApiBreakdown,
  type ApiInStore,
  type EarningsQuery,
} from "@/lib/blink/types/money";
import { cn } from "@/lib/utils";

import { EarningsFilters } from "./earnings-filters";
import { OperationRow } from "./shared";

export function InStoreCard({ data }: { data: ApiInStore }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  return (
    <Card className="space-y-2 p-5">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Monitor className="h-4 w-4" aria-hidden />
        </span>
        <div>
          <p className="font-bold">{t("money.instore_title")}</p>
          <p className="text-xs text-muted-foreground">{t("money.instore_sub")}</p>
        </div>
      </div>
      <p className="text-2xl font-extrabold tabular-nums">{formatCurrency(data.revenue)}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span>{t("money.instore_sales", { count: data.sales_count })}</span>
        <span>{t("money.instore_avg_ticket", { amount: formatCurrency(data.avg_ticket) })}</span>
      </div>
    </Card>
  );
}

function BreakdownCard({
  title,
  totalLabel,
  breakdown,
  debit,
  defaultOpen,
}: {
  title: string;
  totalLabel: string;
  breakdown: ApiBreakdown;
  debit?: boolean;
  defaultOpen?: boolean;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [open, setOpen] = useState(!!defaultOpen);
  const label = (key: string) => {
    const k = `money.earn_bd_${key}`;
    const v = String(t(k as never));
    return v === k ? key : v;
  };

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-4 text-start"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{title}</span>
          <span className={cn("block text-sm font-bold tabular-nums", debit ? "text-foreground" : "text-primary")}>
            {debit ? "−" : ""}
            {formatCurrency(Math.abs(breakdown.total))}
          </span>
        </span>
        <ChevronDown
          className={cn("h-5 w-5 text-muted-foreground transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open && (
        <div className="space-y-1 border-t px-4 py-3 text-sm">
          {breakdown.details.map((d) => (
            <div key={d.key} className="flex items-center justify-between gap-4 py-1">
              <span className="text-muted-foreground">{label(d.key)}</span>
              <span className={cn("font-medium tabular-nums", d.amount < 0 || debit ? "text-destructive" : "text-success")}>
                {d.amount < 0 || debit ? "−" : "+"}
                {formatCurrency(Math.abs(d.amount))}
              </span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-4 border-t pt-2 font-bold">
            <span>{totalLabel}</span>
            <span className="tabular-nums">
              {debit ? "−" : ""}
              {formatCurrency(Math.abs(breakdown.total))}
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}

export function EarningsPageClient({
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
  const [refreshing, startTransition] = useTransition();
  const [visible, setVisible] = useState(true);

  const refresh = () => startTransition(() => router.refresh());

  const header = (
    <PageHeader
      title={t("money.earn_title")}
      action={
        <Button variant="outline" size="sm" className="rounded-full" onClick={refresh} disabled={refreshing}>
          <RefreshCw className={cn("me-2 h-4 w-4", refreshing && "animate-spin")} aria-hidden />
          {t("money.refresh")}
        </Button>
      }
    />
  );

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-6">
      {header}
      <EarningsFilters query={query} stores={stores} />

      {!result.ok ? (
        <LoadError message={result.error} retryLabel={t("money.earn_retry")} onRetry={refresh} />
      ) : (
        <>
          <Card className="border-0 bg-gradient-to-br from-primary to-primary/80 p-6 text-primary-foreground shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-medium opacity-90">{t("money.earn_net_income")}</p>
              <button
                type="button"
                onClick={() => setVisible((v) => !v)}
                aria-label={t(visible ? "money.hide_amounts" : "money.show_amounts")}
                className="rounded-full p-1.5 hover:bg-white/15"
              >
                {visible ? <Eye className="h-5 w-5" aria-hidden /> : <EyeOff className="h-5 w-5" aria-hidden />}
              </button>
            </div>
            <p className="mt-2 text-4xl font-extrabold tabular-nums">
              {visible ? formatCurrency(result.data.net_income) : "••••••"}
            </p>
            <p className="mt-1 text-xs opacity-80">{t("money.earn_items_note")}</p>
            <div className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-white/15 px-4 py-2 text-sm">
              <TrendingUp className="h-4 w-4" aria-hidden />
              <span className="opacity-90">{t("money.earn_sales_transactions")}</span>
              <span className="font-bold tabular-nums">{result.data.sales_count}</span>
            </div>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <BreakdownCard
              title={t("money.earn_gross_income")}
              totalLabel={t("money.earn_total_gross")}
              breakdown={result.data.gross_income}
              defaultOpen
            />
            <BreakdownCard
              title={t("money.earn_commissions_taxes")}
              totalLabel={t("money.earn_total_deducted")}
              breakdown={result.data.commissions_taxes}
              debit
            />
          </div>

          <InStoreCard data={result.data.in_store} />

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">{t("money.earn_recent_operations")}</h2>
              <Link
                href={`/earnings/operations${earningsSearchString(query)}`}
                className="text-sm font-semibold text-primary"
              >
                {t("money.earn_see_all")}
              </Link>
            </div>
            <Card className="p-2">
              {result.data.operations.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">{t("money.earn_no_operations")}</p>
              ) : (
                result.data.operations.slice(0, 5).map((op) => <OperationRow key={op.id} op={op} query={query} />)
              )}
            </Card>
          </section>
        </>
      )}
    </div>
  );
}
