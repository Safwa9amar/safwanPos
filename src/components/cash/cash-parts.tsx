"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { Input } from "@/components/ui/input";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { DENOMINATIONS, denominationsTotal, differenceTone, type CashSummary } from "@/lib/cash-session";
import { cn } from "@/lib/utils";

/** A money amount that never breaks its line; a negative one keeps its minus sign on the left even in Arabic. */
export function MoneyText({ value, className }: { value: number; className?: string }) {
  const { formatCurrency } = useCurrency();
  return (
    <bdi dir="ltr" className={cn("whitespace-nowrap tabular-nums", className)}>
      {formatCurrency(value)}
    </bdi>
  );
}

const TONE_CLASS = {
  ok: "text-emerald-700 dark:text-emerald-400",
  surplus: "text-amber-700 dark:text-amber-400",
  shortage: "text-red-600 dark:text-red-400",
} as const;

/** The difference between counted and expected cash: green when it balances, amber for a surplus, red for a shortage. */
export function DifferenceText({ difference, className }: { difference: number; className?: string }) {
  const tone = differenceTone(difference);
  return (
    <span className={cn("font-semibold", TONE_CLASS[tone], className)}>
      <MoneyText value={difference} className={difference > 0 ? "before:content-['+']" : undefined} />
    </span>
  );
}

export function DifferenceLabel({ difference }: { difference: number }) {
  const { t } = useTranslation();
  const tone = differenceTone(difference);
  return <span className={cn("text-sm font-semibold", TONE_CLASS[tone])}>{t(`cash.diff.${tone}`)}</span>;
}

/** Notes and coins to count: a total that fills the "counted cash" field. */
export function DenominationsCounter({ onTotal }: { onTotal: (total: number) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});

  const change = (key: string, raw: string) => {
    const next = { ...counts, [key]: raw.replace(/[^\d]/g, "") };
    setCounts(next);
    onTotal(denominationsTotal(next));
  };
  const total = denominationsTotal(counts);

  return (
    <div className="rounded-xl border">
      <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm font-medium" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{t("cash.count.toggle")}</span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="space-y-3 border-t p-3">
          {(["note", "coin"] as const).map((kind) => (
            <div key={kind} className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground">{t(kind === "note" ? "cash.count.notes" : "cash.count.coins")}</p>
              <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
                {DENOMINATIONS.filter((d) => d.kind === kind).map((d) => (
                  <label key={d.key} className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-1.5 text-sm">
                    <span className="whitespace-nowrap font-semibold tabular-nums">
                      <bdi dir="ltr">{d.value}</bdi>
                    </span>
                    <Input
                      type="text"
                      inputMode="numeric"
                      dir="ltr"
                      aria-label={t(kind === "note" ? "cash.count.noteAria" : "cash.count.coinAria", { value: d.value })}
                      className="h-8 w-20 text-end tabular-nums"
                      placeholder="0"
                      value={counts[d.key] ?? ""}
                      onChange={(e) => change(d.key, e.target.value)}
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 border-t pt-2 text-sm font-semibold">
            <span>{t("cash.count.total")}</span>
            <MoneyText value={total} />
          </div>
        </div>
      )}
    </div>
  );
}

const Row = ({ label, children, strong, muted }: { label: string; children: React.ReactNode; strong?: boolean; muted?: boolean }) => (
  <div className={cn("flex items-baseline justify-between gap-3 py-1.5 text-sm", strong && "border-t pt-2 text-base font-bold", muted && "text-muted-foreground")}>
    <span className="min-w-0">{label}</span>
    <span className="shrink-0">{children}</span>
  </div>
);

/** Opening float + the cash that came in - the cash that went out = what should be in the drawer. */
export function CashBreakdown({ summary }: { summary: CashSummary }) {
  const { t } = useTranslation();
  return (
    <div className="divide-y rounded-xl border px-3">
      <Row label={t("cash.row.opening")}><MoneyText value={summary.opening_float} /></Row>
      <Row label={t("cash.row.cashSales", { count: summary.cash_sales_count })}><MoneyText value={summary.cash_sales} /></Row>
      <Row label={t("cash.row.deposits")}><MoneyText value={summary.credit_deposits} /></Row>
      <Row label={t("cash.row.debtPayments")}><MoneyText value={summary.debt_payments} /></Row>
      <Row label={t("cash.row.cashIn")}><MoneyText value={summary.cash_in} /></Row>
      <Row label={t("cash.row.cashOut")}><MoneyText value={-summary.cash_out} /></Row>
      <Row label={t("cash.row.refunds")}><MoneyText value={-summary.refunds_cash} /></Row>
      <Row strong label={t("cash.row.expected")}><MoneyText value={summary.expected_cash} /></Row>
    </div>
  );
}

/** The sales that did not touch the drawer, for context. */
export function OtherSales({ summary }: { summary: CashSummary }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-xl bg-muted/50 px-3 py-1 text-sm">
      <Row muted label={t("cash.row.salesCount")}><span className="tabular-nums">{summary.sales_count}</span></Row>
      <Row muted label={t("cash.row.cardSales")}><MoneyText value={summary.card_sales} /></Row>
      <Row muted label={t("cash.row.creditSales")}><MoneyText value={summary.credit_sales} /></Row>
    </div>
  );
}
