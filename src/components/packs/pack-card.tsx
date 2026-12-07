"use client";

import type { ReactNode } from "react";
import { Archive, EyeOff, Pencil, RotateCcw, Trash2, Truck, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import {
  isPackRejected,
  packChannels,
  packPricing,
  packReviewBanner,
  type ChannelPricing,
  type Pack,
  type PriceMap,
} from "@/lib/blink/types/packs";

import { PackImage } from "./pack-image";
import { PackStatusChip } from "./pack-status-chip";

export type PackAction = "edit" | "archive" | "deactivate" | "reactivate" | "cancel_request" | "delete";

interface PackCardProps {
  pack: Pack;
  /** Blink (online) selling prices. */
  prices: PriceMap;
  /** Till selling prices. */
  tillPrices: PriceMap;
  busy: boolean;
  onAction: (action: PackAction, pack: Pack) => void;
}

export function PackCard({ pack, prices, tillPrices, busy, onAction }: PackCardProps) {
  const { t } = useTranslation();
  const pricing = packPricing(pack.items, pack.discountEnabled, pack.discountPercent, prices);
  const banner = packReviewBanner(pack);
  const channels = packChannels(pack, tillPrices, prices);
  const rejected = isPackRejected(pack);

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex gap-3">
        <PackImage src={pack.image} alt={pack.name} className="h-16 w-16" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-semibold">{pack.name}</h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>{t("packs.items_count", { count: pricing.totalItems })}</span>
            {pack.discountEnabled && pack.discountPercent > 0 && (
              <Badge variant="outline" className="px-1.5 py-0 text-[11px]">
                {t("packs.percent_off", { percent: pack.discountPercent })}
              </Badge>
            )}
            {pack.freeDelivery && (
              <Badge variant="outline" className="gap-1 px-1.5 py-0 text-[11px]">
                <Truck className="h-3 w-3" aria-hidden />
                {t("packs.free_delivery")}
              </Badge>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-1.5 rounded-md bg-muted/50 p-2.5 text-sm">
        <ChannelLine label={t("packs.line_pos")} channel={channels.pos} />
        <ChannelLine label={t("packs.line_online")} channel={channels.online} chip={<PackStatusChip pack={pack} />} />
      </div>

      {rejected && pack.reviewNote && (
        <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <span className="font-semibold">{t("packs.banner_rejected_title")}.</span>{" "}
          {t("packs.reject_reason", { note: pack.reviewNote })}
        </p>
      )}
      {banner === "in_review" && (
        <p className="rounded-md bg-warning/15 px-3 py-2 text-xs">
          {pack.freeDelivery ? t("packs.banner_review_free_delivery") : t("packs.banner_review_resubmitted")}
        </p>
      )}
      {banner === "free_delivery_ok" && (
        <p className="rounded-md bg-success/10 px-3 py-2 text-xs">{t("packs.banner_free_delivery_ok_title")}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction("edit", pack)}>
          <Pencil className="me-1.5 h-3.5 w-3.5" aria-hidden />
          {t("packs.edit")}
        </Button>
        {pack.status === "active" && (
          <>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction("deactivate", pack)}>
              <EyeOff className="me-1.5 h-3.5 w-3.5" aria-hidden />
              {t("packs.status_inactive")}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction("archive", pack)}>
              <Archive className="me-1.5 h-3.5 w-3.5" aria-hidden />
              {t("packs.archive")}
            </Button>
          </>
        )}
        {pack.status === "under_review" && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onAction("cancel_request", pack)}>
            <XCircle className="me-1.5 h-3.5 w-3.5" aria-hidden />
            {t("packs.cancel_request")}
          </Button>
        )}
        {(pack.status === "inactive" || pack.status === "archived") && (
          <Button size="sm" disabled={busy} onClick={() => onAction("reactivate", pack)}>
            <RotateCcw className="me-1.5 h-3.5 w-3.5" aria-hidden />
            {rejected ? t("packs.resubmit") : t("packs.reactivate")}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="ms-auto text-destructive hover:text-destructive"
          disabled={busy}
          onClick={() => onAction("delete", pack)}
        >
          <Trash2 className="me-1.5 h-3.5 w-3.5" aria-hidden />
          {t("packs.delete")}
        </Button>
      </div>
    </Card>
  );
}

function ChannelLine({ label, channel, chip }: { label: string; channel: ChannelPricing; chip?: ReactNode }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-xs font-medium text-muted-foreground">{label}</span>
        {chip}
      </div>
      {channel.sold ? (
        <div className="flex items-baseline gap-2 tabular-nums whitespace-nowrap">
          <span className="font-bold text-primary">{formatCurrency(channel.price)}</span>
          {channel.discount > 0 && (
            <span className="text-xs text-muted-foreground line-through">{formatCurrency(channel.original)}</span>
          )}
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">{t("packs.not_sold")}</span>
      )}
    </div>
  );
}
