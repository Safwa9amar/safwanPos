"use client";

import { Monitor } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";
import type { InStoreView } from "@/lib/blink/types/dashboard";
import { formatMoney } from "@/lib/money";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Walk-in sales rung up on Blink POS for the same period; no Blink commission applies to them. */
export function InStoreCard({ data }: { data: InStoreView }) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  return (
    <Card>
      <CardContent className="space-y-2 p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary">
            <Monitor className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold">{tx("dashboard.in_store.title")}</p>
            <p className="text-xs text-muted-foreground">{tx("dashboard.in_store.sub")}</p>
          </div>
        </div>
        <p className="text-2xl font-extrabold">{formatMoney(Math.round(data.revenue), language, 0)}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>{tx("dashboard.in_store.sales", { count: data.salesCount })}</span>
          <span>
            {tx("dashboard.in_store.avg_ticket", { amount: formatMoney(Math.round(data.avgTicket), language, 0) })}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
