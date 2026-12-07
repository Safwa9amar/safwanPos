"use client";

import { FadeImage as Image } from "@/components/ui/fade-image";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ImageIcon, Loader2, RefreshCw, Search, SlidersHorizontal, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/context/language-context";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { OfflineNote } from "@/components/stores/offline-note";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { usePricingProducts } from "@/hooks/use-pricing-products";
import { useTranslation } from "@/hooks/use-translation";
import {
  ALL_CATEGORIES,
  DEFAULT_PRICING_FILTERS,
  PRICE_STATUSES,
  activeFilterCount,
  applyPricingFilters,
  distinctCategories,
  type PriceStatus,
  type PricingFilters,
  type PricingProduct,
} from "@/lib/blink/types/pricing";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { PriceStatusBadge } from "./price-status-badge";
import { PricingFilterSheet } from "./pricing-filter-sheet";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** The review badge the app shows on manual products that Blink hasn't approved yet. */
function ReviewBadge({ product }: { product: PricingProduct }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  if (product.reviewStatus === "approved") return null;
  const rejected = product.reviewStatus === "rejected";
  return (
    <Badge variant={rejected ? "destructive" : "secondary"} className="text-[10px]">
      {tx(rejected ? "pricing.review_rejected" : "pricing.review_pending")}
    </Badge>
  );
}

/**
 * Pricing management: every product with Blink's reference against your price, plus search and filters. The products come from this
 * PC's own copy (it works offline); Blink's review of each price is a saved answer from the server. Sending a price stays online only.
 */
export function PricingPageClient({ initialStatus }: { initialStatus: PriceStatus | null }) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const { dir } = useLanguage();
  const online = useCanActOnline();
  const data = usePricingProducts();
  const products = data.ready ? data.products : null;
  const error = data.error;
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<PricingFilters>(
    initialStatus ? { ...DEFAULT_PRICING_FILTERS, statuses: [initialStatus] } : DEFAULT_PRICING_FILTERS
  );
  const [sheetOpen, setSheetOpen] = useState(false);

  const reload = async () => {
    setLoading(true);
    await data.refresh();
    setLoading(false);
  };

  const categories = useMemo(() => distinctCategories(products ?? []), [products]);
  // What needs the merchant, one tap each.
  const QUICK = {
    all: () => true,
    needs_price: (x: PricingProduct) => !(x.finalPrice > 0),
    review: (x: PricingProduct) => x.suggestionStatus === "pending" || x.reviewStatus === "pending",
    differs: (x: PricingProduct) => x.tillPrice !== undefined && x.finalPrice > 0 && x.tillPrice > 0 && x.finalPrice !== x.tillPrice,
  } as const;
  const [quick, setQuick] = useState<keyof typeof QUICK>("all");
  const filtered = useMemo(() => applyPricingFilters(products ?? [], filters, search), [products, filters, search]);
  const visible = useMemo(() => filtered.filter(QUICK[quick]), [filtered, quick]); // eslint-disable-line react-hooks/exhaustive-deps
  const filterCount = activeFilterCount(filters);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-bold">{tx("pricing.title")}</h1>
        <p className="text-sm text-muted-foreground">{tx("pricing.subtitle")}</p>
      </div>

      {data.ready && data.fromCache && <SavedDataNote savedAt={data.savedAt} fromCache className="mt-0" />}
      {!online && <OfflineNote messageKey="storesArea.pricing.offline_note" />}

      {!products ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border p-10 text-center">
          <p className="text-sm text-muted-foreground">{!data.ready ? tx("storesArea.pricing.not_ready") : (error ?? tx("pricing.load_failed"))}</p>
          <Button variant="outline" onClick={() => void reload()} disabled={loading || !online}>
            {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {tx("pricing.retry")}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tx("pricing.search_placeholder")}
                className="rounded-full ps-9 pe-9"
                aria-label={tx("pricing.search_placeholder")}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={tx("pricing.clear_search")}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <Button type="button" onClick={() => setSheetOpen(true)} className="relative" aria-label={tx("pricing.filter_title")}>
              <SlidersHorizontal />
              <span className="hidden sm:inline">{tx("pricing.filter_title")}</span>
              {filterCount > 0 && (
                <span className="absolute -end-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-background bg-foreground px-1 text-[10px] font-bold text-background">
                  {filterCount}
                </span>
              )}
            </Button>
            <Button type="button" variant="outline" size="icon" onClick={() => void reload()} disabled={loading || !online} aria-label={tx("pricing.refresh")}>
              <RefreshCw className={cn(loading && "animate-spin")} />
            </Button>
          </div>

          {categories.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label={tx("pricing.filter_category")}>
              {[ALL_CATEGORIES, ...categories].map((c) => {
                const active = filters.category === c;
                return (
                  <button
                    key={c}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilters((f) => ({ ...f, category: c }))}
                    className={cn(
                      "shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors",
                      active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent"
                    )}
                  >
                    {c === ALL_CATEGORIES ? tx("pricing.filter_all") : c}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {(Object.keys(QUICK) as (keyof typeof QUICK)[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={quick === k}
                onClick={() => setQuick(k)}
                className={cn(
                  "rounded-full border px-3.5 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-muted",
                  quick === k && "border-foreground bg-foreground text-background hover:bg-foreground"
                )}
              >
                {tx(`pricing.quick.${k}`)} <span className="ms-1 tabular-nums opacity-70">{filtered.filter(QUICK[k]).length}</span>
              </button>
            ))}
          </div>

          {filters.statuses.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>{tx("pricing.filter_status")}:</span>
              {PRICE_STATUSES.filter((s) => filters.statuses.includes(s)).map((s) => (
                <Badge key={s} variant="secondary">
                  {tx(`pricing.status_${s}`)}
                </Badge>
              ))}
              <button type="button" className="text-primary hover:underline" onClick={() => setFilters((f) => ({ ...f, statuses: [] }))}>
                {tx("pricing.clear")}
              </button>
            </div>
          )}

          {visible.length === 0 ? (
            <div className="flex flex-col items-center gap-1 rounded-2xl border border-dashed p-12 text-center">
              <p className="font-semibold">{tx("pricing.empty")}</p>
              <p className="text-sm text-muted-foreground">{tx("pricing.empty_desc")}</p>
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-3 md:grid-cols-2" dir={dir}>
              {visible.map((p) => (
                <li key={p.id} className="min-w-0">
                  <Link href={`/pricing/${p.id}`} className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Card className="flex items-center gap-3 rounded-2xl p-3 transition-colors hover:bg-accent/50">
                      <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-muted">
                        {p.image ? (
                          <Image src={p.image} alt="" fill sizes="64px" className="object-cover" unoptimized />
                        ) : (
                          <ImageIcon className="absolute inset-0 m-auto h-6 w-6 text-muted-foreground" aria-hidden />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="truncate font-semibold">{p.name}</p>
                        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                          {p.category && <span className="truncate">{p.category}</span>}
                          <ReviewBadge product={p} />
                        </div>
                        <div className="flex flex-wrap items-baseline gap-x-3">
                          {p.finalPrice > 0 ? (
                            <span className="font-bold text-primary tabular-nums">{formatMoney(p.finalPrice, language)}</span>
                          ) : (
                            <span className="font-bold text-amber-600">{tx("pricing.set_price")}</span>
                          )}
                          {p.tillPrice !== undefined && p.tillPrice > 0 && (
                            <span className={cn("text-xs tabular-nums", p.finalPrice > 0 && p.finalPrice !== p.tillPrice ? "font-semibold text-foreground" : "text-muted-foreground")}>
                              {tx("pricing.till_price", { price: formatMoney(p.tillPrice, language) })}
                            </span>
                          )}
                          {p.isFromLibrary && p.blinkPrice > 0 && (
                            <span className="text-xs text-muted-foreground">
                              {tx("pricing.blink_ref", { price: formatMoney(p.blinkPrice, language) })}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0"><PriceStatusBadge status={p.suggestionStatus} /></div>
                    </Card>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <PricingFilterSheet open={sheetOpen} onOpenChange={setSheetOpen} categories={categories} value={filters} onApply={setFilters} />
        </>
      )}
    </div>
  );
}
