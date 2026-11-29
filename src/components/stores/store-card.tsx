"use client";

import Link from "next/link";
import { Loader2, Lock, MapPin, Phone, Star, Store as StoreIcon } from "lucide-react";

import { StoreAvatar } from "@/components/shell/store-avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useTranslation } from "@/hooks/use-translation";
import type { StoreCardModel } from "@/lib/blink/types/stores";
import { formatMoney, formatNumber } from "@/lib/money";
import { cn } from "@/lib/utils";
import { StoreReviewNote } from "./store-review-note";
import { StoreStatusPill } from "./store-status-pill";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Why this store cannot hold the till yet (only an active store can). */
const WHY_NOT: Record<string, string> = {
  in_review: "stores.cant_switch.in_review",
  resubmitted: "stores.cant_switch.in_review",
  on_hold: "stores.cant_switch.on_hold",
  hidden: "stores.cant_switch.hidden",
};

/** One store of the owner: logo, status, open state, lifetime figures, and the switch button. */
export function StoreCard({
  store,
  isCurrent,
  switching,
  disabled,
  onSwitch,
}: {
  store: StoreCardModel;
  isCurrent: boolean;
  /** This card's switch is running. */
  switching: boolean;
  /** Another switch is running. */
  disabled: boolean;
  onSwitch: (id: string) => void;
}) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;

  return (
    <Card className={cn("flex flex-col overflow-hidden", isCurrent && "border-2 border-primary")}>
      <div className="relative h-28 bg-accent">
        {store.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={store.cover} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-primary">
            <StoreIcon className="h-9 w-9" aria-hidden />
          </div>
        )}
        {isCurrent && (
          <span className="absolute start-3 top-3 rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground shadow-sm">
            {tx("stores.current")}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start gap-3">
          <StoreAvatar logo={store.logo} name={store.name} className="-mt-9 h-14 w-14 rounded-2xl border-2 border-card bg-card shadow-sm" />
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 className="truncate text-lg font-bold" dir="auto">
              {store.name}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <StoreStatusPill state={store.review.state} />
              {store.open !== null && (
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    store.open ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"
                  )}
                >
                  {tx(store.open ? "store.open" : "store.closed")}
                </span>
              )}
              {store.isPrivate && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-primary">
                  <Lock className="h-3 w-3" aria-hidden />
                  {tx("stores.private")}
                </span>
              )}
              {store.isPrimary && (
                <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground">
                  {tx("stores.primary")}
                </span>
              )}
            </div>
          </div>
        </div>

        <StoreReviewNote review={store.review} />

        <div className="space-y-1 text-sm text-muted-foreground">
          {store.address && (
            <p className="flex items-center gap-2">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="truncate" dir="auto">
                {store.address}
              </span>
            </p>
          )}
          {store.phone && (
            <p className="flex items-center gap-2">
              <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <bdi dir="ltr">{store.phone}</bdi>
            </p>
          )}
        </div>

        <dl className="grid grid-cols-3 gap-2 rounded-xl bg-muted/60 p-3 text-center">
          <div>
            <dt className="text-[11px] font-medium text-muted-foreground">{tx("stores.fig.rating")}</dt>
            <dd className="flex items-center justify-center gap-1 text-sm font-bold">
              <Star className="h-3.5 w-3.5 fill-primary text-primary" aria-hidden />
              {formatNumber(store.rating, language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted-foreground">{tx("stores.fig.orders")}</dt>
            <dd className="text-sm font-bold">{formatNumber(store.ordersCount, language)}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-muted-foreground">{tx("stores.fig.sales")}</dt>
            <dd className="truncate text-sm font-bold">{formatMoney(store.totalSales, language, 0)}</dd>
          </div>
        </dl>

        <div className="mt-auto space-y-2 pt-1">
          {isCurrent ? (
            <Button asChild variant="outline" className="w-full">
              <Link href="/store">{tx("stores.manage")}</Link>
            </Button>
          ) : store.canSwitch ? (
            <Button className="w-full" onClick={() => onSwitch(store.id)} disabled={disabled || switching}>
              {switching && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {tx(switching ? "stores.switching" : "stores.switch")}
            </Button>
          ) : (
            <>
              <Button className="w-full" disabled aria-describedby={`why-${store.id}`}>
                {tx("stores.switch")}
              </Button>
              <p id={`why-${store.id}`} className="text-xs text-muted-foreground">
                {tx(WHY_NOT[store.review.state] ?? "stores.cant_switch.hidden")}
              </p>
            </>
          )}
          <Button asChild variant="ghost" className="w-full">
            <Link href={`/stores/${store.id}`}>{tx("stores.view_details")}</Link>
          </Button>
        </div>
      </div>
    </Card>
  );
}
