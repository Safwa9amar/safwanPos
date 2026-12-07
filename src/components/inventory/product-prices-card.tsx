"use client";

import { Smartphone, Store, Tag } from "lucide-react";
import type { UseFormRegisterReturn } from "react-hook-form";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { autoAcceptRange, decidePrice, referencePrice } from "@/lib/blink/pricing";
import type { ProductWithCategoryAndBarcodes } from "@/lib/blink/types/catalog";
import { currencyLabel, formatMoney, formatNumber } from "@/lib/money";
import { RANGE_ZONE, rangeMarker } from "@/lib/product-edit";
import { cn } from "@/lib/utils";
import { PriceMargin } from "./price-margin";

interface Props {
  product: ProductWithCategoryAndBarcodes;
  /** The same registrations the form had for these two fields. */
  tillReg: UseFormRegisterReturn;
  onlineReg: UseFormRegisterReturn;
  errors: { price?: unknown; onlinePrice?: { message?: string } };
  tillPrice: number;
  onlinePrice: number;
  /** Buy price used for margins (average of the stock on hand, else the last purchase). */
  cost: number | null;
}

const hint = "mt-1.5 flex min-h-[1.25rem] flex-col gap-1 text-xs text-muted-foreground";

/** Buy / till / Blink prices side by side, then the range Blink applies without a review. */
export function ProductPricesCard({ product, tillReg, onlineReg, errors, tillPrice, onlinePrice, cost }: Props) {
  const { t, language } = useTranslation();
  const money = (n: number) => formatMoney(n, language);
  const unit = currencyLabel(language);

  const ref = referencePrice(product.blinkPrice, product.onlinePrice);
  const range = autoAcceptRange(ref);
  const shown = onlinePrice > 0 ? onlinePrice : product.onlinePrice;
  const marker = rangeMarker(range, shown);
  const changed = onlinePrice > 0 && onlinePrice !== product.onlinePrice;
  const outside = changed && decidePrice(ref, onlinePrice) === "review";
  const suggestion = product.suggestionStatus;
  const tillIsOnline = product.posPrice == null;

  const box = "rounded-xl border bg-background p-3";
  const label = "mb-1.5 flex items-center gap-1.5 text-xs font-extrabold";
  const input = "h-11 text-lg font-extrabold tabular-nums";

  return (
    <section className="rounded-2xl border bg-card p-4" aria-label={t("inventory.edit.pricesTitle")}>
      <h3 className="mb-3 flex items-center gap-2 text-sm font-extrabold">
        <Tag className="h-4 w-4 text-primary" aria-hidden />
        {t("inventory.edit.pricesTitle")}
        <span className="ms-auto text-xs font-semibold text-muted-foreground">{t("inventory.edit.marginAuto")}</span>
      </h3>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {/* Buy price: what the stock cost. Set by receiving stock, so it is shown, not typed. */}
        <div className={box}>
          <div className={label}>
            <span>{t("inventory.form.buyPrice")}</span>
            <span className="ms-auto font-semibold text-muted-foreground">{unit}</span>
          </div>
          <div className={cn("flex h-11 items-center text-lg font-extrabold tabular-nums", cost == null && "text-muted-foreground/50")} dir="ltr">
            <bdi className="whitespace-nowrap">{formatNumber(cost ?? 0, language, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</bdi>
          </div>
          <div className={hint}>
            {cost == null ? (
              <span className="font-bold text-warning">{t("inventory.edit.buyHintEmpty")}</span>
            ) : (
              <span className="flex flex-wrap items-center gap-1">
                {t("inventory.edit.buyHintMargin")}
                <PriceMargin price={tillPrice} cost={cost} />
              </span>
            )}
          </div>
        </div>

        {/* Till price */}
        <div className={cn(box, "border-foreground/70")}>
          <Label htmlFor="price" className={label}>
            <Store className="h-3.5 w-3.5" aria-hidden />
            <span>{t("inventory.form.tillPrice")}</span>
            <span className="ms-auto font-semibold text-muted-foreground">{unit}</span>
          </Label>
          <Input id="price" type="number" step="0.01" min="0" required className={input} {...tillReg} />
          <div className={hint}>
            <span>{tillIsOnline ? t("inventory.edit.tillHintSame") : t("inventory.edit.tillHint")}</span>
            {cost != null && tillPrice > 0 && <PriceMargin price={tillPrice} cost={cost} />}
            {!!errors.price && <span className="font-semibold text-destructive">{t("inventory.form.tillRequired")}</span>}
          </div>
        </div>

        {/* Blink (online) price */}
        <div className={cn(box, "border-primary/60 bg-primary/5")}>
          <Label htmlFor="onlinePrice" className={cn(label, "text-primary")}>
            <Smartphone className="h-3.5 w-3.5" aria-hidden />
            <span>{t("inventory.edit.blinkPrice")}</span>
            <span className="ms-auto font-semibold text-muted-foreground">{unit}</span>
          </Label>
          <Input id="onlinePrice" type="number" step="0.01" className={input} {...onlineReg} />
          <div className={hint}>
            {changed ? (
              outside ? (
                <span className="font-bold text-warning">{t("inventory.pricing.outsideRangeReview")}</span>
              ) : (
                <span className="font-bold text-success">{t("inventory.pricing.appliesNow")}</span>
              )
            ) : suggestion ? (
              <span className={cn("font-bold", suggestion === "accepted" && "text-success", suggestion === "pending" && "text-warning", suggestion === "declined" && "text-destructive")}>
                {t(`inventory.pricing.status.${suggestion}` as any)}
              </span>
            ) : (
              <span>{t("inventory.edit.blinkHint")}</span>
            )}
            {Number(onlinePrice) > 0 && <PriceMargin price={Number(onlinePrice)} cost={cost} />}
            {errors.onlinePrice && <span className="font-semibold text-destructive">{String(errors.onlinePrice.message ? t(errors.onlinePrice.message as never) : "")}</span>}
          </div>
        </div>
      </div>

      {suggestion && product.suggestedPrice != null && (suggestion === "pending" || suggestion === "declined") && (
        <div className="mt-3 space-y-1 rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
          <p>
            {suggestion === "pending"
              ? t("inventory.pricing.pendingDetail", { price: money(product.suggestedPrice), current: money(product.onlinePrice) })
              : t("inventory.pricing.declinedDetail", { price: money(product.suggestedPrice), current: money(product.onlinePrice) })}
          </p>
          {product.reviewNote && suggestion === "declined" && <p className="text-destructive">{t("inventory.pricing.reason", { note: product.reviewNote })}</p>}
        </div>
      )}

      {range ? (
        <div className="mt-3 rounded-xl bg-muted/50 px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-2 text-xs font-semibold text-muted-foreground">
            <span>{t("inventory.edit.rangeTitle")}</span>
            <span className="whitespace-nowrap">
              {t("inventory.edit.rangeRef")} <bdi dir="ltr" className="font-extrabold tabular-nums text-foreground">{money(ref)}</bdi>
            </span>
          </div>
          <div dir="ltr" className="relative mb-6 mt-4 h-2 rounded-full bg-warning/25" role="img" aria-label={t("inventory.pricing.withinRangeHint", { min: money(range.min), max: money(range.max) })}>
            <div className="absolute inset-y-0 rounded-full bg-success/40" style={{ left: `${RANGE_ZONE.start}%`, width: `${RANGE_ZONE.end - RANGE_ZONE.start}%` }} />
            {marker && (
              <span
                className={cn("absolute -top-1.5 h-5 w-5 rounded-full border-[3px] border-background shadow", marker.inside ? "bg-primary" : "bg-warning")}
                style={{ left: `${marker.pct}%`, transform: "translateX(-50%)" }}
              />
            )}
            <span className="absolute top-3 whitespace-nowrap text-xs font-semibold tabular-nums text-muted-foreground" style={{ left: `${RANGE_ZONE.start}%`, transform: "translateX(-50%)" }}>
              {money(range.min)}
            </span>
            <span className="absolute top-3 whitespace-nowrap text-xs font-semibold tabular-nums text-muted-foreground" style={{ left: `${RANGE_ZONE.end}%`, transform: "translateX(-50%)" }}>
              {money(range.max)}
            </span>
          </div>
          {marker && !marker.inside && <p className="text-xs font-bold text-warning">{t("inventory.edit.rangeReview")}</p>}
        </div>
      ) : (
        !product.blinkPrice && <p className="mt-3 text-xs text-muted-foreground">{t("inventory.pricing.noReference")}</p>
      )}
    </section>
  );
}
