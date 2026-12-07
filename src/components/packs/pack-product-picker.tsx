"use client";

import { useMemo, useState } from "react";
import { Minus, Plus, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import type { PackProduct } from "@/lib/blink/types/packs";
import { cn } from "@/lib/utils";

import { PackImage } from "./pack-image";

/** productId → quantity of the lines being picked. */
export type ItemSelection = Record<string, number>;

interface Props {
  products: PackProduct[];
  initial: ItemSelection;
  onConfirm: (selection: ItemSelection) => void;
  onCancel: () => void;
}

/** Search the store's products and set a quantity per product (like the app's "Select Products"). */
export function PackProductPicker({ products, initial, onConfirm, onCancel }: Props) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ItemSelection>({ ...initial });

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? products.filter((p) => p.name.toLowerCase().includes(q)) : products;
  }, [products, query]);

  const setQty = (id: string, qty: number) =>
    setSelected((s) => {
      const next = { ...s };
      if (qty <= 0) delete next[id];
      else next[id] = qty;
      return next;
    });

  const count = Object.keys(selected).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("packs.search_products")}
          className="ps-9"
          autoFocus
        />
      </div>

      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pe-1">
        {products.length === 0 ? (
          <p className="empty-text py-8 text-center text-sm text-muted-foreground">{t("packs.products_empty")}</p>
        ) : visible.length === 0 ? (
          <p className="empty-text py-8 text-center text-sm text-muted-foreground">{t("packs.no_results")}</p>
        ) : (
          visible.map((p) => {
            const qty = selected[p.id] ?? 0;
            return (
              <div
                key={p.id}
                className={cn(
                  "flex items-center gap-3 rounded-lg border p-2",
                  qty > 0 && "border-primary bg-accent"
                )}
              >
                <PackImage src={p.image} alt={p.name} className="h-10 w-10" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{p.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatCurrency(p.price)}
                    {!p.isAvailable && ` · ${t("packs.in_stock_na")}`}
                  </p>
                </div>
                {qty === 0 ? (
                  <Button size="sm" variant="outline" onClick={() => setQty(p.id, 1)}>
                    <Plus className="me-1 h-3.5 w-3.5" aria-hidden />
                    {t("packs.add")}
                  </Button>
                ) : (
                  <div className="flex items-center gap-1" dir="ltr">
                    <Button size="icon" variant="outline" className="h-8 w-8" aria-label={t("packs.remove")} onClick={() => setQty(p.id, qty - 1)}>
                      <Minus className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                    <span className="w-7 text-center text-sm font-semibold tabular-nums">{qty}</span>
                    <Button size="icon" variant="outline" className="h-8 w-8" aria-label={t("packs.add")} onClick={() => setQty(p.id, qty + 1)}>
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t pt-3">
        <Button variant="ghost" onClick={onCancel}>
          {t("packs.cancel")}
        </Button>
        <Button onClick={() => onConfirm(selected)}>
          {t("packs.add_n_items", { count })}
        </Button>
      </div>
    </div>
  );
}
