"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Bike, Check, Loader2, PackageCheck, RefreshCw, X } from "lucide-react";

import { actOnOrder, getOrders } from "@/app/orders/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { OrderAction, OrdersScope, RejectReason } from "@/lib/blink/types/orders";
import { deliveryPhase } from "@/lib/order-delivery";
import { REJECT_REASONS, type OrderView } from "@/lib/orders";
import { toLocaleTag } from "@/lib/money";
import { playSound } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { OrderDetailDialog } from "./order-detail-dialog";
import { useDeepLink } from "@/hooks/use-deep-link";
import { OrderStatusChip } from "./order-status-chip";
import { ORDERS_POLL_MS } from "./use-orders-count";

export function OrdersPageClient({
  initialOrders,
  initialError,
}: {
  initialOrders: OrderView[];
  initialError: string | null;
}) {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const [scope, setScope] = useState<OrdersScope>("active");
  const [orders, setOrders] = useState(initialOrders);
  const [error, setError] = useState(initialError);
  const [loading, startLoad] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<OrderView | null>(null);
  const [rejecting, setRejecting] = useState<OrderView | null>(null);
  // /orders?order=<id>: open that order's detail dialog
  useDeepLink("order", (id) => {
    const o = orders.find((x) => x.id === id);
    if (o) setSelected(o);
  });
  const scopeRef = useRef(scope);
  useEffect(() => {
    scopeRef.current = scope;
  }, [scope]);

  const load = useCallback((s: OrdersScope) => {
    startLoad(async () => {
      const res = await getOrders(s);
      if (s !== scopeRef.current) return; // the tab changed while this was in flight
      if ("orders" in res) {
        setOrders(res.orders);
        setError(null);
      } else {
        setError(res.error);
      }
    });
  }, []);

  // Active orders refresh every ~10 s while the tab is visible; history loads on demand.
  useEffect(() => {
    if (scope === "history") {
      load("history");
      return;
    }
    const id = setInterval(() => {
      if (!document.hidden) load("active");
    }, ORDERS_POLL_MS);
    return () => clearInterval(id);
  }, [scope, load]);

  const onScope = (value: string) => {
    const next = value as OrdersScope;
    setScope(next);
    setOrders([]);
    if (next === "active") load("active");
  };

  const act = async (order: OrderView, action: OrderAction, reason?: RejectReason) => {
    setBusyId(order.id);
    const res = await actOnOrder(order.id, action, reason);
    setBusyId(null);
    if ("error" in res) {
      playSound("error");
      toast({ variant: "destructive", title: t("orders.action_failed"), description: res.error });
    } else {
      playSound("success");
      toast({ title: t(`orders.action_done.${action}` as never, { ref: order.ref }) });
    }
    load(scopeRef.current);
  };

  // The card's rider line, as the app words it: who holds it, or who was asked and how it stands.
  const riderLine = (o: OrderView): string | null => {
    const tx = t as unknown as (k: string, p?: Record<string, unknown>) => string;
    const phase = deliveryPhase(o);
    if (phase === "tracking" && o.riderName) return tx("orders.card.rider", { name: o.riderName });
    if (phase === "awaiting_rider") return tx("orders.card.rider_waiting", { name: o.offer?.riderName ?? "" });
    if (phase === "assign" && o.offer?.status === "declined") return tx("orders.card.rider_declined", { name: o.offer.riderName ?? "" });
    if (phase === "assign" && o.offer) return tx("orders.card.rider_expired", { name: o.offer.riderName ?? "" });
    return null;
  };

  const time = (iso: string) =>
    new Date(iso).toLocaleString(toLocaleTag(language), { dateStyle: "short", timeStyle: "short" });

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{t("orders.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("orders.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Tabs value={scope} onValueChange={onScope}>
            <TabsList>
              <TabsTrigger value="active">{t("orders.tab_active")}</TabsTrigger>
              <TabsTrigger value="history">{t("orders.tab_history")}</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button variant="outline" size="icon" onClick={() => load(scope)} aria-label={t("orders.refresh")}>
            <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          </Button>
        </div>
      </div>

      {error && (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center justify-between gap-3 p-4 text-sm text-destructive">
            <span>{t("orders.load_failed")}</span>
            <Button size="sm" variant="outline" onClick={() => load(scope)}>
              {t("orders.retry")}
            </Button>
          </CardContent>
        </Card>
      )}

      {!error && orders.length === 0 && !loading && (
        <div className="flex flex-col items-center gap-2 py-16 text-center text-muted-foreground">
          <PackageCheck className="h-10 w-10" />
          <p className="font-medium text-foreground">
            {scope === "active" ? t("orders.empty_active") : t("orders.empty_history")}
          </p>
          <p className="max-w-sm text-sm">{t("orders.empty_hint")}</p>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {orders.map((order) => {
          const busy = busyId === order.id;
          return (
            <Card
              key={order.id}
              className={cn(order.stage === "pending" && "border-primary/50 shadow-sm ring-1 ring-primary/20")}
            >
              <CardContent className="space-y-3 p-4">
                <button type="button" className="block w-full space-y-2 text-start" onClick={() => setSelected(order)}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{order.ref}</span>
                    <OrderStatusChip stage={order.stage} />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate">{order.customerName ?? t("orders.unknown_customer")}</span>
                    <span className="shrink-0">{time(order.createdAt)}</span>
                  </div>
                  <ul className="space-y-0.5 text-sm">
                    {order.items.slice(0, 3).map((line, i) => (
                      <li key={i} className="truncate">
                        {line.quantity} × {line.name}
                      </li>
                    ))}
                    {order.items.length > 3 && (
                      <li className="text-xs text-muted-foreground">
                        {t("orders.more_items", { count: order.items.length - 3 })}
                      </li>
                    )}
                  </ul>
                  <div className="flex items-center justify-between text-sm">
                    <span className="truncate text-xs text-muted-foreground">
                      {riderLine(order) ?? (order.deliveryMode === "own" ? t("orders.delivery_own") : t("orders.delivery_blink"))}
                    </span>
                    <span className="font-semibold tabular-nums">{formatCurrency(order.total)}</span>
                  </div>
                </button>

                {order.stage === "pending" && (
                  <div className="flex gap-2">
                    <Button className="flex-1" disabled={busy} onClick={() => act(order, "accept")}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                      {t("orders.accept")}
                    </Button>
                    <Button variant="outline" className="flex-1" disabled={busy} onClick={() => setRejecting(order)}>
                      <X className="h-4 w-4" />
                      {t("orders.reject")}
                    </Button>
                  </div>
                )}
                {deliveryPhase(order) === "assign" && (
                  <Button className="w-full" variant="outline" onClick={() => setSelected(order)}>
                    <Bike className="h-4 w-4" />
                    {t("orders.card.assign" as never)}
                  </Button>
                )}
                {order.stage === "accepted" && (
                  <Button className="w-full" disabled={busy} onClick={() => act(order, "ready")}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />}
                    {t("orders.mark_ready")}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <OrderDetailDialog order={selected} onClose={() => setSelected(null)} onChanged={() => load(scopeRef.current)} />

      <Dialog open={!!rejecting} onOpenChange={(open) => !open && setRejecting(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("orders.reject_title", { ref: rejecting?.ref ?? "" })}</DialogTitle>
            <DialogDescription>{t("orders.reject_hint")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {REJECT_REASONS.map((reason) => (
              <Button
                key={reason}
                variant="outline"
                className="h-auto justify-start whitespace-normal py-3 text-start"
                onClick={() => {
                  const order = rejecting;
                  setRejecting(null);
                  if (order) void act(order, "reject", reason);
                }}
              >
                <span>
                  <span className="block font-medium">{t(`orders.reject_reason.${reason}` as never)}</span>
                  {reason === "too_busy" && (
                    <span className="block text-xs font-normal text-muted-foreground">{t("orders.too_busy_hint")}</span>
                  )}
                </span>
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
