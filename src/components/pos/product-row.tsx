"use client";

import { memo, useRef } from "react";
import { Boxes, Package, Plus, Weight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { FadeImage as Image } from "@/components/ui/fade-image";
import { getStockLevel } from "@/app/inventory/stock-level";
import { useCurrency } from "@/hooks/use-currency";
import { useValueChange } from "@/hooks/use-value-change";
import { isWeightedUnit } from "@/lib/blink/types/catalog";
import { popEl, ringEl } from "@/lib/motion-fx";
import { cn } from "@/lib/utils";
import type { Product } from "@/types";

interface ProductRowProps {
  product: Product;
  onProductSelect: (product: Product) => void;
  /** Units of this product already in the carts: the row shows what is left on the shelf. */
  inCart?: number;
  /** Given only for a product that has a carton: a small button on the row adds one carton as its own line. */
  onAddCarton?: (product: Product) => void;
}

/**
 * One product of the till on a phone: a thumbnail, the name, the price and what is left, and a round + at the end.
 * Tapping anywhere on the row adds one (a weighed product asks its weight, as on the tile). Once the product is in
 * the cart, the + shows how many.
 */
function ProductRowComponent({ product, onProductSelect, inCart = 0, onAddCarton }: ProductRowProps) {
  const { t } = useTranslation("translation");
  const { formatCurrency } = useCurrency();
  const countRef = useRef<HTMLSpanElement>(null);
  const rowRef = useRef<HTMLButtonElement>(null);
  useValueChange(inCart, (prev, next) => {
    popEl(countRef.current);
    if (next > prev) ringEl(rowRef.current);
  });
  // Same figure as the tile: 10 in stock with 1 in the cart reads 9.
  const left = Math.round((product.stock - inCart) * 1000) / 1000;
  const stockLevel = getStockLevel({ stock: left, minStock: product.minStock });
  const isWeighted = isWeightedUnit(product.unit);

  return (
    <div className="relative">
      <button
        ref={rowRef}
        type="button"
        onClick={() => onProductSelect(product)}
        aria-label={`${product.name}, ${formatCurrency(product.price)}`}
        className={cn(
          "press flex w-full items-center gap-3 rounded-xl px-2 py-2 text-start [--press-scale:0.99]",
          "transition-colors active:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          stockLevel === "out" && "opacity-70",
        )}
      >
        <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
          {product.image ? (
            <Image src={product.image} alt="" fill sizes="48px" className="object-cover" />
          ) : (
            <span className="grid h-full w-full place-items-center text-muted-foreground">
              <Package className="h-5 w-5" />
            </span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold" title={product.name}>{product.name}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
            <span className="font-bold text-foreground">{formatCurrency(product.price)}</span>
            <span aria-hidden>·</span>
            <span
              className={cn(
                "truncate",
                stockLevel === "out" && "font-semibold text-destructive",
                stockLevel === "low" && "font-semibold text-amber-600 dark:text-amber-500",
              )}
            >
              {t("pos.inStock", { count: left })}
            </span>
            {isWeighted && (
              <span className="flex shrink-0 items-center gap-0.5">
                <Weight className="h-3 w-3" aria-hidden />
                {product.unit}
              </span>
            )}
          </span>
        </span>
        {/* Room for the carton button, which sits over the row (a button cannot hold another). */}
        {onAddCarton && <span className="w-9 shrink-0" aria-hidden />}
        <span
          ref={countRef}
          aria-hidden
          className={cn(
            "grid h-9 min-w-9 shrink-0 place-items-center rounded-full px-2 text-sm font-bold tabular-nums transition-colors",
            inCart > 0 ? "bg-primary text-primary-foreground shadow" : "border bg-background text-primary",
          )}
        >
          {inCart > 0 ? inCart : <Plus className="h-4 w-4" />}
        </span>
      </button>
      {onAddCarton && (
        <button
          type="button"
          onClick={() => onAddCarton(product)}
          aria-label={t("pos.carton.addAria", { name: product.name })}
          title={t("pos.carton.add")}
          className="absolute end-[3.5rem] top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Boxes className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/** Memoised like the tile: typing in the scan box re-renders the list. */
export const ProductRow = memo(ProductRowComponent);
