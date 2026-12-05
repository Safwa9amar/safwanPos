"use client";

import { useCurrency } from "@/hooks/use-currency";
import { marginPct } from "@/lib/inventory";
import { cn } from "@/lib/utils";

/** "+X DA · Y%" margin badge: till (or online) price against a buy price. */
export function PriceMargin({ price, cost, className }: { price: number; cost: number | null | undefined; className?: string }) {
  const { formatCurrency } = useCurrency();
  const pct = marginPct(price, cost);
  if (pct == null || cost == null) {
    return <span className={cn("text-xs text-muted-foreground", className)}>—</span>;
  }
  const negative = pct < 0;
  return (
    <span
      dir="ltr"
      className={cn(
        "inline-flex w-fit rounded-md bg-muted px-1.5 py-0.5 text-xs",
        negative ? "text-destructive" : "text-muted-foreground",
        className,
      )}
    >
      {price - cost >= 0 ? "+" : ""}
      {formatCurrency(price - cost)} · {pct}%
    </span>
  );
}
