"use client";

import { useTranslation } from "react-i18next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { SoldToday } from "@/lib/offline/local-today";

export interface SoldTodayCardProps {
  totals: SoldToday;
  /** The app's money formatter (`useCurrency().formatCurrency`). */
  formatMoney: (value: number) => string;
  className?: string;
}

/** "Sold on this PC today" from the local sales; works with no internet. All data comes by props. */
export function SoldTodayCard({ totals, formatMoney, className }: SoldTodayCardProps) {
  const { t } = useTranslation();
  const rows = [
    ["cash", totals.byPayment.CASH],
    ["card", totals.byPayment.CARD],
    ["credit", totals.byPayment.CREDIT],
  ] as const;
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="text-base">{t("offline.today.title")}</CardTitle>
        <CardDescription>{t("offline.today.hint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <div><p className="text-xs text-muted-foreground">{t("offline.today.revenue")}</p><p className="text-xl font-bold">{formatMoney(totals.total)}</p></div>
          <div><p className="text-xs text-muted-foreground">{t("offline.today.sales")}</p><p className="text-xl font-bold tabular-nums">{totals.count}</p></div>
          <div><p className="text-xs text-muted-foreground">{t("offline.today.items")}</p><p className="text-xl font-bold tabular-nums">{totals.items}</p></div>
        </div>
        <ul className="divide-y rounded-md border text-sm">
          {rows.map(([key, row]) => (
            <li key={key} className="flex items-center justify-between gap-3 px-3 py-2">
              <span>{t(`offline.today.${key}` as never)}<span className="ms-2 text-xs text-muted-foreground tabular-nums">× {row.count}</span></span>
              <span className="font-medium tabular-nums">{formatMoney(row.total)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
