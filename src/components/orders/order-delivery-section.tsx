"use client";

import { useEffect, useState } from "react";
import { Bike, Clock, Loader2, PackageCheck, Truck, UserRound, XCircle } from "lucide-react";

import { actOnOrder, cancelOrderOffer } from "@/app/orders/actions";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { AssignMode } from "@/lib/blink/types/orders";
import {
  canMarkDelivered,
  canMarkPickedUp,
  deliveryPhase,
  formatCountdown,
  riderRequestNotice,
} from "@/lib/order-delivery";
import type { OrderDetailView, OrderView } from "@/lib/orders";
import { playSound } from "@/lib/sounds";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/**
 * Delivery block of the order dialog, following the app's flow: assign (find a Blink rider / my
 * riders) -> waiting for the rider to accept (countdown, ask another, withdraw) -> tracking
 * (an external driver's picked up / delivered are marked here) -> closed.
 */
export function OrderDeliverySection({
  order,
  detail,
  onPick,
  onChanged,
}: {
  order: OrderView;
  detail: OrderDetailView | null;
  onPick: (mode: AssignMode) => void;
  /** The order moved on (a request was withdrawn, a step marked): reload it. */
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [busy, setBusy] = useState<"cancel" | "another" | "picked_up" | "delivered" | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // A 1 s tick only while a request counts down.
  const expiresAt = order.offer?.status === "pending" ? order.offer.expiresAt : null;
  useEffect(() => {
    if (!expiresAt) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  const phase = deliveryPhase(order, now);
  const notice = riderRequestNotice(order, now);
  const riderName = order.riderName ?? order.offer?.riderName ?? null;
  const rider = detail?.deliverer ?? null;
  const showPhone = !!detail && !detail.contactsHidden && !!rider?.phone;

  const withdraw = async (then?: AssignMode) => {
    setBusy(then ? "another" : "cancel");
    const res = await cancelOrderOffer(order.id);
    setBusy(null);
    if ("error" in res) {
      playSound("error");
      // 409: they already answered or it was withdrawn elsewhere; the order refetches below.
      toast({
        variant: res.status === 409 ? "default" : "destructive",
        title: res.status === 409 ? tx("orders.awaiting.changed") : tx("orders.action_failed"),
        description: res.status === 409 ? undefined : res.error,
      });
      onChanged();
      return;
    }
    onChanged();
    if (then) onPick(then);
  };

  const mark = async (action: "picked_up" | "delivered") => {
    setBusy(action);
    const res = await actOnOrder(order.id, action);
    setBusy(null);
    if ("error" in res) {
      playSound("error");
      toast({ variant: "destructive", title: tx("orders.action_failed"), description: res.error });
    } else {
      playSound("success");
      toast({ title: tx(`orders.action_done.${action}`, { ref: order.ref }) });
    }
    onChanged();
  };

  if (phase === "none" || phase === "closed") {
    // Closed with a rider: who delivered. Otherwise nothing to manage.
    if (phase === "closed" && order.stage === "delivered" && riderName) {
      return (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Truck className="h-4 w-4" />
          {tx("orders.delivered_by", { name: riderName })}
        </p>
      );
    }
    return null;
  }

  if (phase === "assign") {
    return (
      <section className="space-y-3 rounded-2xl border border-primary/30 bg-accent/30 p-3">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <PackageCheck className="h-4 w-4 text-primary" />
            {tx("orders.assign.title")}
          </h3>
          <p className="text-xs text-muted-foreground">{tx("orders.assign.prepared_banner")}</p>
        </div>
        {notice && (
          <p className="rounded-lg bg-warning/15 p-2 text-sm">
            {tx(`orders.request.${notice.kind}`, { name: notice.name ?? tx("orders.card.rider_fallback") })}
          </p>
        )}
        {order.isCheckout && <p className="text-xs text-muted-foreground">{tx("orders.assign.checkout_note")}</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant="outline" className="h-auto justify-start py-3 text-start" onClick={() => onPick("blink")}>
            <Bike className="h-5 w-5 shrink-0 text-primary" />
            <span>
              <span className="block font-medium">{tx("orders.assign.blink_title")}</span>
              <span className="block whitespace-normal text-xs font-normal text-muted-foreground">
                {tx("orders.assign.request_note")}
              </span>
            </span>
          </Button>
          <Button variant="outline" className="h-auto justify-start py-3 text-start" onClick={() => onPick("own")}>
            <UserRound className="h-5 w-5 shrink-0 text-primary" />
            <span>
              <span className="block font-medium">{tx("orders.assign.own_title")}</span>
              <span className="block whitespace-normal text-xs font-normal text-muted-foreground">
                {tx("orders.assign.own_sub")}
              </span>
            </span>
          </Button>
        </div>
      </section>
    );
  }

  if (phase === "awaiting_rider") {
    const left = expiresAt ? Math.max(0, Date.parse(expiresAt) - now) : 0;
    const mode = order.offer?.mode ?? "blink";
    return (
      <section className="space-y-3 rounded-2xl border border-primary/30 bg-accent/30 p-3">
        <div className="flex items-start gap-3">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold">
              {tx("orders.awaiting.title", { name: riderName ?? tx("orders.card.rider_fallback") })}
            </h3>
            <p className="text-xs text-muted-foreground">{tx("orders.awaiting.text")}</p>
          </div>
          <div className="text-end">
            <p className="text-lg font-bold tabular-nums text-primary" dir="ltr">
              {formatCountdown(left)}
            </p>
            <p className="text-[11px] text-muted-foreground">{tx("orders.awaiting.remaining")}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy !== null} onClick={() => void withdraw(mode)}>
            {busy === "another" && <Loader2 className="h-4 w-4 animate-spin" />}
            {tx("orders.awaiting.choose_another")}
          </Button>
          <Button variant="outline" disabled={busy !== null} onClick={() => void withdraw()}>
            {busy === "cancel" ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
            {tx("orders.awaiting.cancel")}
          </Button>
        </div>
      </section>
    );
  }

  // tracking
  const pickedUp = canMarkPickedUp(order);
  const delivered = canMarkDelivered(order);
  const title =
    order.status === "on_the_way"
      ? tx("orders.tracking.title")
      : !order.riderId
        ? tx("orders.tracking.title_pickup")
        : order.status === "heading_to_store"
          ? tx("orders.tracking.title_heading")
          : tx("orders.tracking.title_at_store");
  return (
    <section className="space-y-3 rounded-2xl border p-3">
      <div className="flex items-start gap-3">
        <Truck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold">{title}</h3>
          <p className="truncate text-sm">
            {riderName}
            {showPhone && (
              <span className="ms-2 text-muted-foreground" dir="ltr">
                {rider?.phone}
              </span>
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {order.deliveryMode === "own" ? tx("orders.delivery_own") : tx("orders.delivery_blink")}
            {riderName && order.riderId ? ` · ${tx("orders.tracking.app_hint", { name: riderName })}` : ""}
          </p>
        </div>
      </div>
      {(pickedUp || delivered) && (
        <Button className="w-full" disabled={busy !== null} onClick={() => void mark(pickedUp ? "picked_up" : "delivered")}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />}
          {pickedUp ? tx("orders.tracking.mark_picked_up") : tx("orders.tracking.mark_delivered")}
        </Button>
      )}
    </section>
  );
}
