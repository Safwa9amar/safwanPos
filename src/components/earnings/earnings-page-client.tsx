"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronDown, Eye, EyeOff, Monitor, RefreshCw, TrendingUp } from "lucide-react";

import { LoadError, PageHeader } from "@/components/blink-cash/shared";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { NotSavedView } from "@/components/services/not-saved-view";
import { AsOfNote } from "@/components/services/as-of-note";
import { OnlineAction } from "@/components/services/online-action";
import { ServicesLoading } from "@/components/services/skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useEarnings, useEarningsQuery, useScopeStores } from "@/hooks/use-services-data";
import { useTranslation } from "@/hooks/use-translation";
import {
  earningsSearchString,
  type ApiBreakdown,
  type ApiInStore,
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

export function EarningsPageClient() {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const query = useEarningsQuery();
  const earnings = useEarnings(query);
  const stores = useScopeStores().data ?? [];
  const [visible, setVisible] = useState(true);

  const refresh = () => void earnings.refresh();

  const header = (
    <PageHeader
      title={t("money.earn_title")}
      action={
        <OnlineAction messageKey="services.needs.refresh">
          <Button variant="outline" size="sm" className="rounded-full" onClick={refresh} disabled={earnings.loading}>
            <RefreshCw className={cn("me-2 h-4 w-4", earnings.loading && "animate-spin")} aria-hidden />
            {t("money.refresh")}
          </Button>
        </OnlineAction>
      }
    />
  );
  const data = earnings.data;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-6">
      {header}
      <EarningsFilters query={query} stores={stores} />
      <SavedDataNote savedAt={earnings.savedAt} fromCache={earnings.fromCache} />

      {earnings.loading && !data ? (
        <ServicesLoading />
      ) : !data ? (
        earnings.notSaved ? (
          <NotSavedView titleKey="services.earnings.notSavedTitle" bodyKey="services.earnings.notSavedBody" onRetry={refresh} />
        ) : (
          <LoadError message={earnings.error ?? t("money.load_error")} retryLabel={t("money.earn_retry")} onRetry={refresh} />
        )
      ) : (
        <>
          <Card className="border-0 bg-gradient-to-br from-primary to-primary/80 p-4 text-primary-foreground shadow-lg sm:p-6">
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
            <p className="mt-2 break-words text-3xl font-extrabold tabular-nums sm:text-4xl">
              {visible ? formatCurrency(data.net_income) : "••••••"}
            </p>
            <p className="mt-1 text-xs opacity-80">{t("money.earn_items_note")}</p>
            <div className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-white/15 px-4 py-2 text-sm">
              <TrendingUp className="h-4 w-4" aria-hidden />
              <span className="opacity-90">{t("money.earn_sales_transactions")}</span>
              <span className="font-bold tabular-nums">{data.sales_count}</span>
            </div>
          </Card>
          <AsOfNote savedAt={earnings.savedAt} fromCache={earnings.fromCache} kind="earnings" className="-mt-3" />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <BreakdownCard
              title={t("money.earn_gross_income")}
              totalLabel={t("money.earn_total_gross")}
              breakdown={data.gross_income}
              defaultOpen
            />
            <BreakdownCard
              title={t("money.earn_commissions_taxes")}
              totalLabel={t("money.earn_total_deducted")}
              breakdown={data.commissions_taxes}
              debit
            />
          </div>

          <InStoreCard data={data.in_store} />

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
              {data.operations.length === 0 ? (
                <p className="empty-text py-8 text-center text-sm text-muted-foreground">{t("money.earn_no_operations")}</p>
              ) : (
                data.operations.slice(0, 5).map((op) => <OperationRow key={op.id} op={op} query={query} />)
              )}
            </Card>
          </section>
        </>
      )}
    </div>
  );
}
