"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getPriceHistory } from "@/app/inventory/pricing-actions";
import { OnlineOnly } from "@/components/offline/online-only";
import { useIsOffline } from "@/hooks/use-is-offline";
import { useTranslation } from "@/hooks/use-translation";
import type { PriceChange } from "@/lib/blink/pricing";
import { formatMoney, toLocaleTag } from "@/lib/money";

export type PriceHistoryState = { status: "loading" } | { status: "error" } | { status: "ready"; changes: PriceChange[] };

/** The product's price changes (needs internet: nothing is fetched while offline). */
export function usePriceHistory(productId: string | null) {
  const offline = useIsOffline();
  const [state, setState] = useState<PriceHistoryState>({ status: "loading" });

  const load = useCallback(async () => {
    if (!productId) return;
    setState({ status: "loading" });
    const res = await getPriceHistory(productId);
    setState(res.changes ? { status: "ready", changes: res.changes } : { status: "error" });
  }, [productId]);

  useEffect(() => {
    if (!offline) void load();
  }, [load, offline]);

  return { state, reload: load };
}

/** The price history tab: a timeline of every change of the online price. */
export function ProductPriceHistory({ state, onRetry }: { state: PriceHistoryState; onRetry: () => void }) {
  const { t, language } = useTranslation();
  const money = (n: number | null) => (n == null ? "—" : formatMoney(n, language));
  const when = (d: Date) =>
    Number.isNaN(d.getTime()) ? "" : d.toLocaleString(toLocaleTag(language), { dateStyle: "medium", timeStyle: "short" });

  return (
    <section className="rounded-2xl border bg-card p-4" aria-label={t("inventory.pricing.history.title")}>
      <h3 className="mb-3 text-sm font-extrabold">{t("inventory.pricing.history.title")}</h3>
      <OnlineOnly>
        {state.status === "loading" && (
          <div className="flex justify-center py-2">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={t("inventory.pricing.history.loading")} />
          </div>
        )}
        {state.status === "error" && (
          <Button type="button" variant="ghost" size="sm" className="h-auto px-0 text-destructive" onClick={onRetry}>
            {t("inventory.pricing.history.error")}
          </Button>
        )}
        {state.status === "ready" && state.changes.length === 0 && (
          <p className="text-xs text-muted-foreground">{t("inventory.pricing.history.empty")}</p>
        )}
        {state.status === "ready" && state.changes.length > 0 && (
          <ol className="relative ms-2 space-y-4 border-s-2 ps-4">
            {state.changes.map((c) => (
              <li key={c.id} className="relative space-y-0.5">
                <span className="absolute -start-[25px] top-1.5 h-3 w-3 rounded-full border-2 border-card bg-primary" aria-hidden />
                <div className="text-xs text-muted-foreground">
                  <bdi dir="ltr" className="tabular-nums whitespace-nowrap">{when(c.changedAt)}</bdi>
                </div>
                <div className="text-sm font-bold">
                  <bdi dir="ltr" className="tabular-nums whitespace-nowrap">{money(c.oldPrice)}</bdi> → <bdi dir="ltr" className="tabular-nums whitespace-nowrap">{money(c.newPrice)}</bdi>
                </div>
                <div className="text-xs font-semibold text-primary">{t(`inventory.pricing.history.source.${c.source}` as any)}</div>
                {c.blink && (
                  <div className="text-xs text-muted-foreground">
                    {t("inventory.pricing.history.blinkPrice", { oldPrice: money(c.blink.oldPrice), newPrice: money(c.blink.newPrice) })}
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </OnlineOnly>
    </section>
  );
}
