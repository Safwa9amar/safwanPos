"use client";

import { useEffect, useRef } from "react";
import { Loader2 } from "lucide-react";

import { loadPriceHistory } from "@/app/pricing/actions";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import type { PriceChange } from "@/lib/blink/pricing";
import { useSnapshot } from "@/hooks/use-snapshot";
import { formatMoney, toLocaleTag } from "@/lib/money";
import { SnapshotFetchError } from "@/lib/offline/snapshots";
import { priceHistoryKey } from "@/lib/offline/stores-snapshots";

type Tx = (k: string, o?: Record<string, unknown>) => string;
type StoredChange = Omit<PriceChange, "changedAt"> & { changedAt: string };

/** The product's price history (`GET /merchant/products/{id}/price-history`), newest first. */
export function PriceHistory({ productId, refreshKey }: { productId: string; refreshKey: string }) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  // The last answer is kept on this PC (`stores.pricing.history.<id>`, dates as ISO text) so the timeline opens offline once it was seen.
  const snap = useSnapshot<StoredChange[]>(
    priceHistoryKey(productId),
    async () => {
      const res = await loadPriceHistory(productId);
      if (!res.changes) throw new SnapshotFetchError(res.error ?? "", res.error ? undefined : "network");
      return res.changes.map((c) => ({ ...c, changedAt: new Date(c.changedAt).toISOString() }));
    },
    { minRole: "perm:online_manage" }
  );
  const { refresh } = snap;
  // A new price (refreshKey) reloads the timeline.
  const firstKey = useRef(refreshKey);
  useEffect(() => {
    if (firstKey.current === refreshKey) return;
    firstKey.current = refreshKey;
    void refresh();
  }, [refreshKey, refresh]);
  const state: { status: "loading" } | { status: "error" } | { status: "none" } | { status: "ready"; changes: PriceChange[] } = snap.loading
    ? { status: "loading" }
    : snap.data
      ? { status: "ready", changes: snap.data.map((c) => ({ ...c, changedAt: new Date(c.changedAt) })) }
      : snap.notSaved && !snap.error
        ? { status: "none" }
        : { status: "error" };
  const load = () => void refresh();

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
      {state.status === "none" && <p className="text-sm text-muted-foreground">{tx("storesArea.pricing.history_none")}</p>}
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
