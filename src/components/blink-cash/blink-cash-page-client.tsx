"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, ChevronDown, Eye, EyeOff, Info, Store } from "lucide-react";

import type { MoneyResult } from "@/app/blink-cash/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import {
  duesStatusTone,
  type DuesOverview,
  type DuesTransaction,
  type StoreDues,
} from "@/lib/blink/types/money";
import { cn } from "@/lib/utils";

import { LoadError, PageHeader, ToneChip, useDateFormat } from "./shared";

export function DuesTxRow({ tx }: { tx: DuesTransaction }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const date = useDateFormat();
  return (
    <Link
      href={`/blink-cash/dues/${tx.id}`}
      className="flex items-center gap-3 rounded-xl p-3 transition-colors hover:bg-muted/60"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
        <ArrowUpRight className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">
          {t("money.dues_payment")}
          {tx.storeName ? ` · ${tx.storeName}` : ""}
        </span>
        <span className="block text-xs text-muted-foreground">{date(tx.createdAt)}</span>
      </span>
      <span className="flex flex-col items-end gap-1">
        <span className="text-sm font-bold tabular-nums">-{formatCurrency(tx.amount)}</span>
        <ToneChip tone={duesStatusTone(tx.status)}>
          {t(`money.status_${tx.status}` as never)}
        </ToneChip>
      </span>
    </Link>
  );
}

function StoreDuesCard({ store, payHref }: { store: StoreDues; payHref: string }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [open, setOpen] = useState(false);

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-4 text-start"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Store className="h-5 w-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{store.storeName}</span>
          <span className="block text-sm font-medium text-primary">
            {formatCurrency(store.duesPayable)} {t("money.payable")}
          </span>
        </span>
        <ChevronDown
          className={cn("h-5 w-5 text-muted-foreground transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open && (
        <div className="space-y-1 border-t px-4 py-3 text-sm">
          <Line label={t("money.total_profit")} value={formatCurrency(store.totalProfit)} />
          <Line
            label={t("money.dues_payable")}
            value={formatCurrency(store.duesPayable)}
            valueClass="text-primary font-bold"
          />
          <Line label={t("money.fees")} value={formatCurrency(store.fees)} />
          {store.duesPayable > 0 && (
            <Button asChild className="mt-3 w-full rounded-full">
              <Link href={payHref}>{t("money.pay_dues")}</Link>
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

function Line({ label, value, valueClass }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("font-medium tabular-nums", valueClass)}>{value}</span>
    </div>
  );
}

export function BlinkCashPageClient({ result }: { result: MoneyResult<DuesOverview> }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [visible, setVisible] = useState(true);

  const refresh = () => startTransition(() => router.refresh());

  if (!result.ok) {
    return (
      <div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-6">
        <PageHeader title={t("money.cash_title")} />
        <LoadError message={result.error} retryLabel={t("money.retry")} onRetry={refresh} />
      </div>
    );
  }

  const { totalDues, commissionPercent, stores, transactions } = result.data;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 p-4 md:p-6">
      <PageHeader title={t("money.cash_title")} />

      <Card className="relative overflow-hidden border-0 bg-gradient-to-br from-primary to-primary/80 p-6 text-primary-foreground shadow-lg">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm font-medium opacity-90">{t("money.total_dues")}</p>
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
          {visible ? formatCurrency(totalDues) : "••••••"}
        </p>
        {totalDues > 0 ? (
          <Button asChild variant="secondary" className="mt-5 rounded-full text-primary">
            <Link href="/blink-cash/pay">{t("money.pay_dues")}</Link>
          </Button>
        ) : (
          <p className="mt-3 text-sm opacity-90">{t("money.no_dues")}</p>
        )}
      </Card>

      {commissionPercent > 0 && (
        <div className="flex gap-3 rounded-2xl border bg-muted/40 p-4 text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          <div className="space-y-0.5">
            <p className="font-semibold">
              {t("money.commission_rate")}: {commissionPercent}%
            </p>
            <p className="text-muted-foreground">
              {t("money.commission_note", { rate: commissionPercent })}
            </p>
          </div>
        </div>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">{t("money.dues_per_store")}</h2>
          <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-primary">
            {stores.length} {t("money.stores_label")}
          </span>
        </div>
        {stores.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("money.no_stores")}</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {stores.map((s) => (
              <StoreDuesCard
                key={s.storeId}
                store={s}
                payHref={`/blink-cash/pay?store=${encodeURIComponent(s.storeId)}`}
              />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">{t("money.recent_transactions")}</h2>
          {transactions.length > 0 && (
            <Link href="/blink-cash/transactions" className="text-sm font-semibold text-primary">
              {t("money.view_all")}
            </Link>
          )}
        </div>
        <Card className="p-2">
          {transactions.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t("money.no_transactions")}
            </p>
          ) : (
            transactions.slice(0, 5).map((tx) => <DuesTxRow key={tx.id} tx={tx} />)
          )}
        </Card>
      </section>
    </div>
  );
}
