"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useLanguage } from "@/context/language-context";
import { useTranslation } from "@/hooks/use-translation";
import {
  ALL_CATEGORIES,
  DEFAULT_PRICING_FILTERS,
  PRICE_SORTS,
  PRICE_STATUSES,
  type PriceSort,
  type PriceStatus,
  type PricingFilters,
} from "@/lib/blink/types/pricing";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const STATUS_KEY: Record<PriceStatus, string> = {
  suggested: "pricing.suggested",
  not_suggested: "pricing.filter_not_suggested",
  pending: "pricing.pending_review",
  rejected: "pricing.rejected",
};
const SORT_KEY: Record<PriceSort, string> = {
  default: "pricing.sort_default",
  price_asc: "pricing.sort_price_asc",
  price_desc: "pricing.sort_price_desc",
  name_asc: "pricing.sort_name_asc",
};

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent"
      )}
    >
      {children}
    </button>
  );
}

/** The app's "Filter Products" sheet: category, pricing status, price range, sort. */
export function PricingFilterSheet({
  open,
  onOpenChange,
  categories,
  value,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: string[];
  value: PricingFilters;
  onApply: (filters: PricingFilters) => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { dir } = useLanguage();
  // Re-seed the draft from the applied filters each time the sheet opens.
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(open);
  if (open !== seen) {
    setSeen(open);
    if (open) setDraft(value);
  }

  const toggleStatus = (s: PriceStatus) =>
    setDraft((d) => ({ ...d, statuses: d.statuses.includes(s) ? d.statuses.filter((x) => x !== s) : [...d.statuses, s] }));

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={dir === "rtl" ? "left" : "right"} className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="space-y-1 border-b p-4 text-start">
          <SheetTitle>{tx("pricing.filter_title")}</SheetTitle>
          <SheetDescription className="sr-only">{tx("pricing.filter_title")}</SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-6 overflow-y-auto p-4">
          <section className="space-y-2">
            <Label>{tx("pricing.filter_category")}</Label>
            <div className="flex flex-wrap gap-2">
              {[ALL_CATEGORIES, ...categories].map((c) => (
                <Chip key={c} active={draft.category === c} onClick={() => setDraft((d) => ({ ...d, category: c }))}>
                  {c === ALL_CATEGORIES ? tx("pricing.filter_all") : c}
                </Chip>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <Label>{tx("pricing.filter_status")}</Label>
            <div className="flex flex-wrap gap-2">
              {PRICE_STATUSES.map((s) => (
                <Chip key={s} active={draft.statuses.includes(s)} onClick={() => toggleStatus(s)}>
                  {tx(STATUS_KEY[s])}
                </Chip>
              ))}
            </div>
          </section>

          <section className="space-y-2">
            <Label>{tx("pricing.filter_price_range")}</Label>
            <div className="flex items-center gap-3">
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                placeholder={tx("pricing.min")}
                value={draft.minPrice}
                onChange={(e) => setDraft((d) => ({ ...d, minPrice: e.target.value }))}
                dir="ltr"
              />
              <span className="text-muted-foreground">–</span>
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                placeholder={tx("pricing.max")}
                value={draft.maxPrice}
                onChange={(e) => setDraft((d) => ({ ...d, maxPrice: e.target.value }))}
                dir="ltr"
              />
            </div>
          </section>

          <section className="space-y-2">
            <Label>{tx("pricing.sort_by")}</Label>
            <div className="flex flex-wrap gap-2">
              {PRICE_SORTS.map((s) => (
                <Chip key={s} active={draft.sort === s} onClick={() => setDraft((d) => ({ ...d, sort: s }))}>
                  {tx(SORT_KEY[s])}
                </Chip>
              ))}
            </div>
          </section>
        </div>

        <SheetFooter className="flex-row gap-2 border-t p-4 sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => setDraft(DEFAULT_PRICING_FILTERS)}>
            {tx("pricing.reset_all")}
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {tx("pricing.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => {
                onApply(draft);
                onOpenChange(false);
              }}
            >
              {tx("pricing.apply_filters")}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
