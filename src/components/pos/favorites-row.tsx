"use client";

import { FadeImage as Image } from "@/components/ui/fade-image";
import { Package, Star } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useCurrency } from "@/hooks/use-currency";
import type { Product } from "@/types";

/** The pinned products, one tap each, above the product grid. Renders nothing when there are none. */
export function FavoritesRow({ products, onAdd }: { products: Product[]; onAdd: (product: Product) => void }) {
  const { t } = useTranslation("translation");
  const { formatCurrency } = useCurrency();
  if (products.length === 0) return null;

  return (
    <section aria-label={t("pos.favorites.title")} className="shrink-0 border-b px-2 pb-2 pt-1">
      <p className="mb-1 flex items-center gap-1 px-1 text-xs font-semibold text-muted-foreground">
        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden />
        {t("pos.favorites.title")}
      </p>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {products.map((product) => (
          <button
            key={product.id}
            type="button"
            onClick={() => onAdd(product)}
            aria-label={`${product.name}, ${formatCurrency(product.price)}`}
            className="press flex w-24 shrink-0 flex-col overflow-hidden rounded-lg border bg-card text-start transition-[box-shadow,scale] [--press-scale:0.96] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="relative block h-14 w-full bg-muted">
              {product.image ? (
                <Image src={product.image} alt="" fill sizes="96px" className="object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center"><Package className="h-6 w-6 text-muted-foreground" /></span>
              )}
            </span>
            <span className="line-clamp-2 break-words px-1.5 pt-1 text-xs font-medium leading-tight" title={product.name}>{product.name}</span>
            <span className="whitespace-nowrap px-1.5 pb-1.5 pt-0.5 text-xs font-bold tabular-nums">{formatCurrency(product.price)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
