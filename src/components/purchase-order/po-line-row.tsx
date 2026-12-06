"use client";

import { Minus, Plus, X } from "lucide-react";

import { NumInput } from "@/components/invoice-scan/num-input";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { costTrend, lineTotal, stockAfter, stepQuantity, type PoLine } from "@/lib/purchase-order/model";
import { currencyLabel } from "@/lib/money";
import { cn } from "@/lib/utils";

/** One order line: qty stepper, cost per unit (trend vs last cost), line total, remove, stock X → Y. */
export function PoLineRow({
  line,
  flash,
  onQuantity,
  onCost,
  onRemove,
  onTouch,
}: {
  line: PoLine;
  flash: boolean;
  onQuantity: (q: number) => void;
  onCost: (c: number) => void;
  onRemove: () => void;
  onTouch: () => void;
}) {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const trend = costTrend(line.costPrice, line.lastCost);

  return (
    <div onFocusCapture={onTouch} onPointerDown={onTouch} className={cn("grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 border-b px-4 py-3", flash && "animate-pulse bg-primary/10")}>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-bold">
        <span className="truncate">{line.name}</span>
        {line.origin === "library" && <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">{t("po.new.line.from_library")}</span>}
        {line.origin === "new" && <span className="rounded-full bg-warning/10 px-2 py-0.5 text-xs font-semibold text-warning">{t("po.new.line.new_product")}</span>}
      </div>
      <button type="button" onClick={onRemove} aria-label={t("po.new.line.remove")} className="flex h-8 w-8 items-center justify-center text-muted-foreground hover:text-destructive">
        <X className="h-4 w-4" />
      </button>

      <div className="col-span-2 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center overflow-hidden rounded-lg border bg-background">
          <button type="button" className="h-8 w-8 hover:bg-muted" aria-label={t("po.new.line.minus")} onClick={() => onQuantity(stepQuantity(line.quantity, -1))}>
            <Minus className="mx-auto h-4 w-4" />
          </button>
          <NumInput
            value={line.quantity}
            onChange={(v) => onQuantity(v != null && v > 0 ? v : 1)}
            aria-label={t("po.quantity")}
            className="h-8 w-14 rounded-none border-0 text-center font-bold"
          />
          <button type="button" className="h-8 w-8 hover:bg-muted" aria-label={t("po.new.line.plus")} onClick={() => onQuantity(stepQuantity(line.quantity, 1))}>
            <Plus className="mx-auto h-4 w-4" />
          </button>
        </span>
        <span className="inline-flex items-center gap-1 rounded-lg border bg-background px-2">
          <NumInput value={line.costPrice} onChange={(v) => onCost(Math.max(0, v ?? 0))} aria-label={t("po.costPrice")} className="h-8 w-20 border-0 px-1" />
          <span className="text-xs text-muted-foreground">{currencyLabel(language)}</span>
        </span>
        {trend === "up" && <span className="text-xs font-semibold text-destructive">▲ {t("po.new.line.was", { cost: formatCurrency(line.lastCost ?? 0) })}</span>}
        {trend === "down" && <span className="text-xs font-semibold text-success">▼ {t("po.new.line.was", { cost: formatCurrency(line.lastCost ?? 0) })}</span>}
        {trend === "same" && <span className="text-xs text-muted-foreground">{t("po.new.line.same")}</span>}
        <span className="ms-auto font-extrabold tabular-nums">{formatCurrency(lineTotal(line))}</span>
      </div>
      <p className="col-span-2 text-xs text-muted-foreground">
        {t("po.new.line.stock_after", { from: line.stock, to: stockAfter(line) })}
      </p>
    </div>
  );
}
