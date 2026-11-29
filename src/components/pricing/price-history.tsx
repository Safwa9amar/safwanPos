"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { loadPriceHistory } from "@/app/pricing/actions";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import type { PriceChange } from "@/lib/blink/pricing";
import { formatMoney, toLocaleTag } from "@/lib/money";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** The product's price history (`GET /merchant/products/{id}/price-history`), newest first. */
export function PriceHistory({ productId, refreshKey }: { productId: string; refreshKey: string }) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const [state, setState] = useState<{ status: "loading" } | { status: "error" } | { status: "ready"; changes: PriceChange[] }>({
    status: "loading",
  });

  const load = useCallback(async () => {
    setState({ status: "loading" });
    const res = await loadPriceHistory(productId);
    setState(res.changes ? { status: "ready", changes: res.changes } : { status: "error" });
  }, [productId]);

  // A new price (refreshKey) reloads the timeline.
  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const money = (n: number | null) => (n == null ? "—" : formatMoney(n, language));
  const when = (d: Date) =>
    Number.isNaN(d.getTime()) ? "" : d.toLocaleString(toLocaleTag(language), { dateStyle: "medium", timeStyle: "short" });

  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4" aria-label={tx("inventory.pricing.history.title")}>
      <h3 className="text-base font-bold">{tx("inventory.pricing.history.title")}</h3>
      {state.status === "loading" && (
        <div className="flex justify-center py-2">
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={tx("inventory.pricing.history.loading")} />
        </div>
      )}
      {state.status === "error" && (
        <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => void load()}>
          {tx("inventory.pricing.history.error")}
        </Button>
      )}
      {state.status === "ready" && state.changes.length === 0 && (
        <p className="text-sm text-muted-foreground">{tx("inventory.pricing.history.empty")}</p>
      )}
      {state.status === "ready" && state.changes.length > 0 && (
        <ol className="relative ms-2 space-y-4 border-s ps-4">
          {state.changes.map((c) => (
            <li key={c.id} className="relative space-y-0.5">
              <span className="absolute -start-[21px] top-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden />
              <div className="text-xs text-muted-foreground">{when(c.changedAt)}</div>
              <div className="text-sm font-semibold">
                <bdi>{money(c.oldPrice)}</bdi> → <bdi>{money(c.newPrice)}</bdi>
              </div>
              <div className="text-xs font-medium text-primary">{tx(`inventory.pricing.history.source.${c.source}`)}</div>
              {c.blink && (
                <div className="text-xs text-muted-foreground">
                  {tx("inventory.pricing.history.blinkPrice", { oldPrice: money(c.blink.oldPrice), newPrice: money(c.blink.newPrice) })}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
