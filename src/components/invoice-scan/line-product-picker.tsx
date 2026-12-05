"use client";

import { Library, Loader2, Plus, Search } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { searchLibrary } from "@/app/product-discovery/actions";
import { getProductOptions } from "@/app/suppliers/actions";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { localizedLibraryField } from "@/lib/blink/types/library";
import type { ProductOption } from "@/lib/blink/types/suppliers";
import type { ChosenProduct } from "@/lib/invoice-scan/review";

interface LibraryHit {
  id: string;
  title: string;
  image: string | null;
  inStore: boolean;
}

export function optionToChosen(o: ProductOption): ChosenProduct {
  return {
    type: "existing",
    id: o.id,
    title: o.name,
    image_url: o.image || null,
    stock: o.stock,
    cost_price: o.costPrice,
    pos_price: o.price,
    sale_unit: o.unit || null,
  };
}

/**
 * "It's another product" / "Change": search the store's products (name + barcode)
 * and the Blink Library, or create a new product from the invoice's name.
 */
export function LineProductPicker({
  children,
  initialQuery,
  onPick,
  onCreateNew,
}: {
  children: ReactNode;
  initialQuery: string;
  onPick: (p: ChosenProduct) => void;
  onCreateNew: (title: string) => void;
}) {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(initialQuery);
  const [store, setStore] = useState<ProductOption[]>([]);
  const [library, setLibrary] = useState<LibraryHit[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) {
      setStore([]);
      setLibrary([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      const [s, l] = await Promise.all([getProductOptions(q), searchLibrary(q)]);
      if (cancelled) return;
      setStore(s.products ?? []);
      setLibrary(
        (l.products ?? []).slice(0, 8).map((p) => ({
          id: p.id,
          title: localizedLibraryField(p, "name", language) || p.barcode || p.id,
          image: p.photos?.[0] ?? null,
          inStore: p.in_store,
        }))
      );
      setLoading(false);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, language]);

  const done = (fn: () => void) => {
    fn();
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setQuery(initialQuery);
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-80 p-2" align="start">
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("invoice_scan.picker.search")}
            className="ps-8"
          />
        </div>
        <div className="max-h-72 space-y-1 overflow-y-auto">
          {loading && (
            <p className="flex items-center gap-2 p-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("invoice_scan.picker.searching")}
            </p>
          )}
          {store.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => done(() => onPick(optionToChosen(o)))}
              className="flex w-full items-center justify-between gap-2 rounded-md p-2 text-start hover:bg-muted"
            >
              <span className="min-w-0 truncate text-sm font-medium">{o.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{formatCurrency(o.price)}</span>
            </button>
          ))}
          {library.length > 0 && (
            <p className="px-2 pt-2 text-xs font-semibold uppercase text-muted-foreground">
              {t("invoice_scan.picker.library")}
            </p>
          )}
          {library.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={p.inStore}
              onClick={() =>
                done(() => onPick({ type: "library", library_id: p.id, title: p.title, image_url: p.image, pos_price: null }))
              }
              className="flex w-full items-center justify-between gap-2 rounded-md p-2 text-start hover:bg-muted disabled:opacity-50"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm">
                <Library className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{p.title}</span>
              </span>
              {p.inStore && <Badge variant="secondary">{t("invoice_scan.picker.in_store")}</Badge>}
            </button>
          ))}
          {!loading && query.trim() && store.length === 0 && library.length === 0 && (
            <p className="p-2 text-sm text-muted-foreground">{t("invoice_scan.picker.none")}</p>
          )}
          {query.trim() && (
            <button
              type="button"
              onClick={() => done(() => onCreateNew(query.trim()))}
              className="flex w-full items-center gap-2 rounded-md p-2 text-start text-sm font-medium text-primary hover:bg-muted"
            >
              <Plus className="h-4 w-4" />
              {t("invoice_scan.picker.create", { name: query.trim() })}
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
