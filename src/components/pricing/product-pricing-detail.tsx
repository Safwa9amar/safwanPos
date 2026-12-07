"use client";

import { FadeImage as Image } from "@/components/ui/fade-image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronLeft, ImageIcon, Loader2, RefreshCw, Tag } from "lucide-react";

import { suggestPrice } from "@/app/pricing/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { OfflineNote } from "@/components/stores/offline-note";
import { useSync } from "@/context/sync-context";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { suggestionNote, type PricingProduct, type SuggestionStatus } from "@/lib/blink/types/pricing";
import { formatMoney } from "@/lib/money";
import { PRICING_OVERRIDE_MS, pricingCaughtUp } from "@/lib/offline/pricing-local";
import { cn } from "@/lib/utils";
import { PriceEditor } from "./price-editor";
import { PriceHistory } from "./price-history";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const SUGGESTION_LOOK: Record<SuggestionStatus, { key: string; className: string }> = {
  accepted: { key: "pricing.accepted", className: "bg-success/10 text-success" },
  pending: { key: "pricing.pending_review", className: "bg-warning/15 text-warning" },
  rejected: { key: "pricing.rejected", className: "bg-destructive/10 text-destructive" },
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 break-words text-end font-medium">{value}</span>
    </div>
  );
}

function Tier({ label, value, tone, badge }: { label: string; value: string; tone?: string; badge?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-muted/60 px-4 py-3">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={cn("text-lg font-bold tabular-nums", tone)}>{value}</p>
      </div>
      {badge && <div className="shrink-0">{badge}</div>}
    </div>
  );
}

/**
 * One product's pricing, like the app: the Blink 3-tier view (Blink, suggested, final) for
 * library products, the price editor for manual ones, an expandable overview and the price history.
 */
export function ProductPricingDetail({
  initialProduct,
  initialError,
  onReload,
}: {
  /** This PC's copy of the product (with Blink's review laid on it); null = not there. */
  initialProduct: PricingProduct | null;
  initialError: string | null;
  /** Ask the server for Blink's review of the prices again. */
  onReload: () => Promise<void>;
}) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  // Sending a price is decided by Blink (applied now, or reviewed): never queued, online only.
  const online = useCanActOnline();
  const { syncNow } = useSync();
  // The product Blink returned for the last price sent from this screen. It stays on screen until this PC's copy has caught up with it
  // (the pull brings the new price a moment later), so the old price never shows next to an "accepted" suggestion. A few minutes at
  // most: after that the saved copy is shown whatever it holds (Blink may have changed the product again meanwhile).
  const [override, setOverride] = useState<PricingProduct | null>(null);
  useEffect(() => {
    if (!override) return;
    const id = setTimeout(() => setOverride(null), PRICING_OVERRIDE_MS);
    return () => clearTimeout(id);
  }, [override]);
  const caughtUp = !!override && !!initialProduct && pricingCaughtUp(initialProduct, override);
  if (caughtUp) setOverride(null); // render-phase reset: the saved copy has the new price, stop covering it
  const product = override && !caughtUp ? override : initialProduct;
  const error = initialError;
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Bumped after each accepted suggestion so the history reloads.
  const [historyKey, setHistoryKey] = useState("0");
  const money = (n: number) => formatMoney(n, language);

  const reload = async () => {
    setLoading(true);
    await onReload();
    setLoading(false);
  };

  const back = (
    <Link
      href="/pricing"
      className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
    >
      <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
      {tx("pricing.title")}
    </Link>
  );

  if (!product) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-4 p-4 md:p-6">
        {back}
        <div className="flex flex-col items-center gap-3 rounded-2xl border p-10 text-center">
          <Tag className="h-10 w-10 text-muted-foreground" aria-hidden />
          <p className="text-sm text-muted-foreground">{error ?? tx("pricing.not_found")}</p>
          {error && (
            <Button variant="outline" onClick={() => void reload()} disabled={loading || !online}>
              {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              {tx("pricing.retry")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  const isManual = !product.isFromLibrary;
  const note = suggestionNote(product);
  const badge = product.suggestionStatus ? SUGGESTION_LOOK[product.suggestionStatus] : null;
  const detail =
    note === "pending"
      ? tx("pricing.pending_detail", { price: money(product.suggestedPrice ?? 0), current: money(product.finalPrice) })
      : note === "rejected"
        ? tx("pricing.rejected_detail", { price: money(product.suggestedPrice ?? 0), current: money(product.finalPrice) })
        : null;
  const reason = product.suggestionStatus === "rejected" && product.reviewNote ? tx("pricing.reject_reason", { note: product.reviewNote }) : null;
  const reviewLabel =
    product.reviewStatus === "approved"
      ? tx("pricing.review_live")
      : tx(product.reviewStatus === "rejected" ? "pricing.review_rejected" : "pricing.review_pending");

  const meta = [product.category, product.unit, isManual ? tx("pricing.manual_product") : product.brand].filter(Boolean).join(" · ");

  const onSubmit = async (price: number) => {
    setSubmitting(true);
    const res = await suggestPrice(product.id, price);
    setSubmitting(false);
    if ("error" in res) {
      // e.g. 409 stale: Blink reviewed the price meanwhile — show the fresh product.
      toast({ variant: "destructive", title: tx("pricing.error"), description: res.error });
      if (res.code === "stale") void reload();
      return;
    }
    setOverride(res.product);
    syncNow();
    void onReload();
    setSuggesting(false);
    setHistoryKey(String(Date.now()));
    if (res.outcome === "applied") {
      toast({ title: tx("pricing.applied_title"), description: tx("pricing.applied_msg", { price: money(res.product.finalPrice) }) });
    } else {
      toast({
        title: tx("pricing.sent_review_title"),
        description: tx("pricing.sent_review_msg", { price: money(price), current: money(res.product.finalPrice) }),
      });
    }
  };

  const banner = badge && (
    <div className={cn("space-y-1 rounded-xl px-4 py-3 text-sm", badge.className)}>
      <p className="font-semibold">
        {tx("pricing.your_suggestion")} — {tx(badge.key)}
      </p>
      {detail && <p className="text-foreground">{detail}</p>}
      {reason && <p className="text-muted-foreground">{reason}</p>}
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-4 md:p-6">
      {back}
      <h1 className="text-2xl font-bold">{tx("pricing.detail_title")}</h1>

      <div className="flex items-center gap-3 rounded-2xl border bg-card p-3">
        <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-muted">
          {product.image ? (
            <Image src={product.image} alt="" fill sizes="64px" className="object-cover" unoptimized />
          ) : (
            <ImageIcon className="absolute inset-0 m-auto h-6 w-6 text-muted-foreground" aria-hidden />
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="truncate font-semibold">{product.name}</p>
          {meta && <p className="truncate text-xs text-muted-foreground">{meta}</p>}
          {isManual && product.reviewStatus !== "approved" ? (
            <Badge variant={product.reviewStatus === "rejected" ? "destructive" : "secondary"}>{reviewLabel}</Badge>
          ) : (
            !isManual &&
            product.barcode && (
              <p className="text-xs text-muted-foreground" dir="ltr">
                {tx("pricing.barcode")}: <bdi>{product.barcode}</bdi>
              </p>
            )
          )}
        </div>
      </div>

      <div className="rounded-2xl border bg-card">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start text-sm font-semibold"
        >
          {tx("pricing.overview_toggle")}
          <ChevronDown className={cn("h-4 w-4 transition-transform", expanded && "rotate-180")} aria-hidden />
        </button>
        {expanded && (
          <div className="space-y-3 border-t px-4 py-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-primary">{tx("pricing.product_overview")}</p>
              <Row label={tx("pricing.name")} value={product.name} />
              <Row label={tx("pricing.description")} value={product.description || "—"} />
              <Row label={tx("pricing.barcode")} value={product.barcode || "—"} />
              <Row label={tx("pricing.brand")} value={product.brand || "—"} />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-primary">{tx("pricing.technical_details")}</p>
              <Row label={tx("pricing.category")} value={product.category || "—"} />
              <Row label={tx("pricing.unit")} value={product.unit || "—"} />
              <Row label={tx("pricing.source")} value={isManual ? tx("pricing.source_manual") : tx("pricing.source_library")} />
              <Row label={tx("pricing.status")} value={reviewLabel} />
            </div>
          </div>
        )}
      </div>

      {!online && <OfflineNote messageKey="storesArea.pricing.offline_submit" />}

      {isManual ? (
        <div className="space-y-3">
          {banner}
          <fieldset disabled={!online} className="m-0 min-w-0 border-0 p-0">
          <PriceEditor
            key={`${product.finalPrice}-${product.suggestedPrice}-${product.suggestionStatus}`}
            blinkPrice={product.blinkPrice}
            livePrice={product.finalPrice}
            initialPrice={product.suggestedPrice ?? (product.finalPrice || undefined)}
            onSubmit={onSubmit}
            loading={submitting}
            title={tx("pricing.set_your_price")}
          />
          </fieldset>
        </div>
      ) : (
        <div className="space-y-3 rounded-2xl border bg-card p-4">
          <h2 className="text-base font-bold">{tx("pricing.pricing_information")}</h2>
          <Tier
            label={tx("pricing.blink_pricing")}
            value={product.blinkPrice > 0 ? money(product.blinkPrice) : "—"}
            tone="text-muted-foreground"
            badge={
              <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">{tx("pricing.market_rate")}</span>
            }
          />
          <Tier
            label={tx("pricing.suggested_pricing")}
            value={product.suggestedPrice != null ? money(product.suggestedPrice) : "—"}
            tone="text-warning"
            badge={badge && <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", badge.className)}>{tx(badge.key)}</span>}
          />
          {(detail || reason) && (
            <div className={cn("space-y-1 rounded-xl px-4 py-3 text-sm", badge?.className ?? "bg-muted")}>
              {detail && <p className="text-foreground">{detail}</p>}
              {reason && <p className="text-muted-foreground">{reason}</p>}
            </div>
          )}
          <Tier label={tx("pricing.final_pricing")} value={money(product.finalPrice)} tone="text-primary" />

          {suggesting ? (
            <fieldset disabled={!online} className="m-0 min-w-0 border-0 p-0">
              <PriceEditor
                blinkPrice={product.blinkPrice}
                livePrice={product.finalPrice}
                initialPrice={product.suggestedPrice ?? product.finalPrice}
                onSubmit={onSubmit}
                loading={submitting}
              />
            </fieldset>
          ) : (
            <Button className="w-full" disabled={!online} onClick={() => setSuggesting(true)}>
              <Tag />
              {tx("pricing.suggest_new_price")}
            </Button>
          )}
        </div>
      )}

      <PriceHistory productId={product.id} refreshKey={historyKey} />
    </div>
  );
}
