"use client";

import { ArrowDownLeft, ArrowUpRight, Printer } from "lucide-react";

import { CashBreakdown, DifferenceLabel, DifferenceText, MoneyText, OtherSales } from "@/components/cash/cash-parts";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { usePrintCashSession } from "@/hooks/use-print-cash-session";
import type { CashMovement, CashSession, CashSummary } from "@/lib/cash-session";
import type { CashSessionPrint } from "@/lib/print/templates/cash-session";

export const whenText = (iso: string | null | undefined, language: string): string => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString(language, { dateStyle: "short", timeStyle: "short" });
  } catch {
    return iso;
  }
};

/** What the print template needs, from a stored session (or the one just closed) and its movements. */
export function reportPrintData(session: CashSession, summary: CashSummary, movements: readonly CashMovement[], till: CashSessionPrint["till"]): CashSessionPrint {
  return {
    openedAt: session.opened_at,
    closedAt: session.closed_at ?? null,
    openedBy: session.opened_by_name ?? null,
    closedBy: session.closed_by_name ?? null,
    till,
    openNote: session.open_note ?? null,
    closeNote: session.close_note ?? null,
    summary,
    countedCash: session.counted_cash ?? null,
    difference: session.difference ?? null,
    movements: movements.map((m) => ({ kind: m.kind, amount: m.amount, reason: m.reason, note: m.note ?? null, createdAt: m.created_at })),
  };
}

/** The summary of a session whose stored one is missing (still open, or an older row): only what the movements say. */
export function fallbackSummary(session: CashSession, movements: readonly CashMovement[]): CashSummary {
  const sum = (kind: "in" | "out") => movements.filter((m) => m.kind === kind).reduce((n, m) => n + m.amount, 0);
  return {
    opening_float: session.opening_float,
    cash_sales: 0,
    cash_sales_count: 0,
    credit_deposits: 0,
    debt_payments: 0,
    cash_in: sum("in"),
    cash_out: sum("out"),
    refunds_cash: 0,
    card_sales: 0,
    credit_sales: 0,
    sales_count: 0,
    expected_cash: session.expected_cash ?? 0,
  };
}

/** The end-of-day report of one drawer session: breakdown, count, difference, movements. `actions` go next to Print (Done, ...). */
export function CashReport({ session, summary, movements, till, actions }: { session: CashSession; summary: CashSummary; movements: readonly CashMovement[]; till: CashSessionPrint["till"]; actions?: React.ReactNode }) {
  const { t, language } = useTranslation();
  const print = usePrintCashSession();
  const closed = !!session.closed_at;
  const tillText = till ? [till.code != null ? `#${till.code}` : null, till.name].filter(Boolean).join(" ") : "";

  return (
    <div className="space-y-4">
      <div className="space-y-0.5 text-sm text-muted-foreground">
        {tillText && <p>{t("cash.report.till")}: <bdi>{tillText}</bdi></p>}
        <p>{t("cash.report.openedAt")}: <bdi dir="ltr">{whenText(session.opened_at, language)}</bdi>{session.opened_by_name ? <> · <bdi>{session.opened_by_name}</bdi></> : null}</p>
        {closed && <p>{t("cash.report.closedAt")}: <bdi dir="ltr">{whenText(session.closed_at, language)}</bdi>{session.closed_by_name ? <> · <bdi>{session.closed_by_name}</bdi></> : null}</p>}
      </div>

      <CashBreakdown summary={summary} />

      {closed && session.counted_cash != null && session.difference != null && (
        <div className="space-y-1 rounded-xl border p-3">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span>{t("cash.row.counted")}</span>
            <MoneyText value={session.counted_cash} className="font-semibold" />
          </div>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span>{t("cash.row.difference")}</span>
            <DifferenceText difference={session.difference} />
          </div>
          <DifferenceLabel difference={session.difference} />
        </div>
      )}

      <OtherSales summary={summary} />

      {movements.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-sm font-semibold">{t("cash.report.movements")}</p>
          <ul className="divide-y rounded-xl border px-3">
            {movements.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 py-2 text-sm">
                <div className="flex min-w-0 items-start gap-2">
                  {m.kind === "in" ? <ArrowDownLeft className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden /> : <ArrowUpRight className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden />}
                  <div className="min-w-0">
                    <p className="font-medium">{t(`cash.reason.${m.reason}`)}</p>
                    <p className="break-words text-xs text-muted-foreground">
                      <bdi dir="ltr">{whenText(m.created_at, language)}</bdi>
                      {m.staff_name ? <> · <bdi>{m.staff_name}</bdi></> : null}
                      {m.note ? <> · {m.note}</> : null}
                    </p>
                  </div>
                </div>
                <MoneyText value={m.kind === "in" ? m.amount : -m.amount} className="shrink-0 font-semibold" />
              </li>
            ))}
          </ul>
        </div>
      )}

      {(session.open_note || session.close_note) && (
        <div className="space-y-1 rounded-xl bg-muted/50 p-3 text-sm">
          {session.open_note && <p className="break-words">{session.open_note}</p>}
          {session.close_note && <p className="break-words">{session.close_note}</p>}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" onClick={() => void print(reportPrintData(session, summary, movements, till))}>
          <Printer className="me-2 h-4 w-4" aria-hidden />
          {t("cash.report.print")}
        </Button>
        {actions}
      </div>
    </div>
  );
}
