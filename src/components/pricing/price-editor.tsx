"use client";

import { useState } from "react";
import { Loader2, Lock, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { autoAcceptRange, decidePrice, referencePrice } from "@/lib/blink/pricing";
import { parsePriceInput } from "@/lib/blink/types/pricing";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/**
 * The app's price editor: Blink's locked reference, your price, and the live ±20 % rule.
 * Within the band a suggestion applies at once; further away it still goes through but
 * waits for Blink's review (the field warns about it).
 */
export function PriceEditor({
  blinkPrice,
  livePrice,
  initialPrice,
  onSubmit,
  loading,
  title,
  submitLabel,
}: {
  blinkPrice: number;
  livePrice: number;
  initialPrice?: number | null;
  onSubmit: (price: number) => void | Promise<void>;
  loading?: boolean;
  title?: string;
  submitLabel?: string;
}) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const [value, setValue] = useState(initialPrice != null && initialPrice > 0 ? String(initialPrice) : "");

  const reference = referencePrice(blinkPrice, livePrice);
  const range = autoAcceptRange(reference);
  const parsed = parsePriceInput(value);
  const needsReview = parsed != null && decidePrice(reference, parsed) === "review";
  const rangeParams = range ? { min: formatMoney(range.min, language), max: formatMoney(range.max, language) } : null;

  return (
    <form
      className="space-y-4 rounded-2xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (parsed != null && !loading) void onSubmit(parsed);
      }}
    >
      {title && <h3 className="text-base font-bold">{title}</h3>}

      {blinkPrice > 0 && (
        <div className="space-y-1.5">
          <Label>{tx("pricing.blink_suggested_price")}</Label>
          <div className="flex h-10 items-center justify-between rounded-md border bg-muted px-3 text-sm text-muted-foreground">
            <span>{formatMoney(blinkPrice, language)}</span>
            <Lock className="h-4 w-4" aria-hidden />
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="my-price">{rangeParams ? tx("pricing.my_suggested_price") : tx("pricing.set_selling_price")}</Label>
        <div className="relative">
          <Input
            id="my-price"
            type="text"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="0"
            maxLength={12}
            dir="ltr"
            className={cn("pe-14", needsReview && "border-warning focus-visible:ring-warning")}
            autoComplete="off"
          />
          <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
            {tx("pricing.currency")}
          </span>
        </div>
        <p className={cn("text-xs", needsReview ? "text-warning" : "text-muted-foreground")}>
          {needsReview && rangeParams
            ? tx("pricing.outside_range_review", rangeParams)
            : rangeParams
              ? tx("pricing.within_range_hint", rangeParams)
              : tx("pricing.no_reference")}
        </p>
      </div>

      <Button type="submit" className="w-full" disabled={parsed == null || loading}>
        {loading ? <Loader2 className="animate-spin" /> : <Send />}
        {submitLabel ?? tx("pricing.submit_suggestion")}
      </Button>
    </form>
  );
}
