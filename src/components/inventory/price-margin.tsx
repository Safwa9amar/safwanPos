"use client";

import { useCurrency } from "@/hooks/use-currency";
import { marginPct } from "@/lib/inventory";
import { cn } from "@/lib/utils";

/**
 * A signed amount of money that reads correctly in Arabic too: the sign and the digits are one left-to-right run,
 * the currency follows the page direction ("+20,00 دج"). Without the split, the sign and the percent after it
 * end up on the wrong side of an Arabic currency name.
 */
export function SignedMoney({ amount }: { amount: number }) {
  const { formatCurrency } = useCurrency();
  const sign = amount >= 0 ? "+" : "-";
  const text = formatCurrency(Math.abs(amount));
  const parts = /^([\d.,'\s\u00A0\u202F]+)(.*)$/.exec(text);
  if (!parts || !parts[2].trim()) {
    return (
      <bdi dir="ltr">
        {sign}
        {text}
      </bdi>
    );
  }
  return (
    <span className="whitespace-nowrap">
      <bdi dir="ltr">
        {sign}
        {parts[1].trim()}
      </bdi>{" "}
      <bdi>{parts[2].trim()}</bdi>
    </span>
  );
}

/**
 * "+X DA · Y%" margin badge: till (or online) price against a buy price. The percent is the margin on the selling
 * price by default; `basis="cost"` gives the markup on the buy price (the add sheet, to agree with its quick chips).
 */
export function PriceMargin({
  price,
  cost,
  className,
  basis = "price",
}: {
  price: number;
  cost: number | null | undefined;
  className?: string;
  basis?: "price" | "cost";
}) {
  const margin = marginPct(price, cost);
  if (margin == null || cost == null) {
    return <span className={cn("text-xs text-muted-foreground", className)}>—</span>;
  }
  const pct = basis === "cost" && cost > 0 ? Math.round(((price - cost) / cost) * 100) : margin;
  const negative = pct < 0;
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-xs",
        negative ? "text-destructive" : "text-muted-foreground",
        className,
      )}
    >
      <SignedMoney amount={price - cost} />
      <span aria-hidden>·</span>
      <bdi dir="ltr">{pct}%</bdi>
    </span>
  );
}
