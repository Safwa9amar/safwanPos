"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Store } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getPriceHistory } from "@/app/inventory/pricing-actions";
import { OnlineOnly } from "@/components/offline/online-only";
import { useTranslation } from "@/hooks/use-translation";
import { autoAcceptRange, referencePrice, type PriceChange } from "@/lib/blink/pricing";
import { formatMoney, toLocaleTag } from "@/lib/money";
import type { ProductWithCategoryAndBarcodes } from "@/lib/blink/types/catalog";

/**
 * Pricing like the Blink app: Blink's reference price, the current online
 * price, the pending / accepted / declined suggestion with Blink's note, the
 * ±20 % auto-accept band, the in-store till price (kept apart: it never
 * reaches Blink customers) and the price history timeline.
 */
export function ProductPricingPanel({ product }: { product: ProductWithCategoryAndBarcodes }) {
  const { t, language } = useTranslation();
  const money = (n: number) => formatMoney(n, language);
  const ref = referencePrice(product.blinkPrice, product.onlinePrice);
  const range = autoAcceptRange(ref);
  const tillIsOnline = product.posPrice == null;
  const suggestion = product.suggestionStatus;

  return (
    <section className="space-y-3 rounded-md border p-3" aria-label={t("inventory.pricing.title")}>
      <h3 className="text-sm font-semibold">{t("inventory.pricing.title")}</h3>

      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div className="space-y-0.5">
          <dt className="text-xs text-muted-foreground">{t("inventory.pricing.blinkReference")}</dt>
          <dd className="font-semibold">{product.blinkPrice ? money(product.blinkPrice) : "—"}</dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-xs text-muted-foreground">{t("inventory.pricing.onlinePrice")}</dt>
          <dd className="font-semibold">{money(product.onlinePrice)}</dd>
        </div>
      </dl>

      {!product.blinkPrice && <p className="text-xs text-muted-foreground">{t("inventory.pricing.noReference")}</p>}

      {suggestion && product.suggestedPrice != null && (
        <div className="space-y-1 rounded-md bg-muted/40 p-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">{t("inventory.pricing.yourSuggestion")}</span>
            <span className="font-semibold">{money(product.suggestedPrice)}</span>
            <Badge
              variant={suggestion === "declined" ? "destructive" : suggestion === "accepted" ? "default" : "secondary"}
            >
              {t(`inventory.pricing.status.${suggestion}` as any)}
            </Badge>
          </div>
          {suggestion === "pending" && (
            <p className="text-xs text-muted-foreground">
              {t("inventory.pricing.pendingDetail", { price: money(product.suggestedPrice), current: money(product.onlinePrice) })}
            </p>
          )}
          {suggestion === "declined" && (
            <p className="text-xs text-muted-foreground">
              {t("inventory.pricing.declinedDetail", { price: money(product.suggestedPrice), current: money(product.onlinePrice) })}
            </p>
          )}
          {product.reviewNote && suggestion === "declined" && (
            <p className="text-xs text-destructive">{t("inventory.pricing.reason", { note: product.reviewNote })}</p>
          )}
        </div>
      )}

      {range && (
        <p className="text-xs text-muted-foreground">
          {t("inventory.pricing.withinRangeHint", { min: money(range.min), max: money(range.max) })}
        </p>
      )}

      <div className="flex items-start gap-2 rounded-md border border-dashed p-2 text-sm">
        <Store className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">{t("inventory.pricing.tillPrice")}</span>
            <span className="font-semibold">{money(product.price)}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {tillIsOnline ? t("inventory.pricing.tillSameAsOnline") : t("inventory.pricing.tillHelp")}
          </p>
        </div>
      </div>

      <OnlineOnly>
        <PriceHistory productId={product.id} language={language} />
      </OnlineOnly>
    </section>
  );
}

function PriceHistory({ productId, language }: { productId: string; language: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<{ status: "loading" } | { status: "error" } | { status: "ready"; changes: PriceChange[] }>({ status: "loading" });

  const load = useCallback(async () => {
    setState({ status: "loading" });
    const res = await getPriceHistory(productId);
    setState(res.changes ? { status: "ready", changes: res.changes } : { status: "error" });
  }, [productId]);

  useEffect(() => {
    void load();
  }, [load]);

  const money = (n: number | null) => (n == null ? "—" : formatMoney(n, language));
  const when = (d: Date) =>
    Number.isNaN(d.getTime()) ? "" : d.toLocaleString(toLocaleTag(language), { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold text-muted-foreground">{t("inventory.pricing.history.title")}</h4>
      {state.status === "loading" && (
        <div className="flex justify-center py-2">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={t("inventory.pricing.history.loading")} />
        </div>
      )}
      {state.status === "error" && (
        <Button type="button" variant="ghost" size="sm" className="h-auto px-0 text-destructive" onClick={() => void load()}>
          {t("inventory.pricing.history.error")}
        </Button>
      )}
      {state.status === "ready" && state.changes.length === 0 && (
        <p className="text-xs text-muted-foreground">{t("inventory.pricing.history.empty")}</p>
      )}
      {state.status === "ready" && state.changes.length > 0 && (
        <ol className="relative ms-2 space-y-3 border-s ps-4">
          {state.changes.map((c) => (
            <li key={c.id} className="relative space-y-0.5">
              <span className="absolute -start-[21px] top-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden />
              <div className="text-xs text-muted-foreground">{when(c.changedAt)}</div>
              <div className="text-sm font-semibold">
                <bdi>{money(c.oldPrice)}</bdi> → <bdi>{money(c.newPrice)}</bdi>
              </div>
              <div className="text-xs font-medium text-primary">{t(`inventory.pricing.history.source.${c.source}` as any)}</div>
              {c.blink && (
                <div className="text-xs text-muted-foreground">
                  {t("inventory.pricing.history.blinkPrice", { oldPrice: money(c.blink.oldPrice), newPrice: money(c.blink.newPrice) })}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
