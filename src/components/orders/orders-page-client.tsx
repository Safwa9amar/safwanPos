"use client";

import { useEffect, useRef, useState } from "react";
import { Bike, Check, Loader2, PackageCheck, RefreshCw, WifiOff, X } from "lucide-react";

import { actOnOrder } from "@/app/orders/actions";
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { useIsOffline } from "@/hooks/use-is-offline";
import { useCurrency } from "@/hooks/use-currency";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { OrderAction, OrdersScope, RejectReason } from "@/lib/blink/types/orders";
import { deliveryPhase } from "@/lib/order-delivery";
import { REJECT_REASONS, type OrderView } from "@/lib/orders";
import { toLocaleTag } from "@/lib/money";
import { loadOrders } from "@/lib/offline/stores-loaders";
import { DEFAULT_ORDERS_SCOPE, ordersKey, shouldPollOrders } from "@/lib/offline/stores-snapshots";
import { relativeTime } from "@/lib/offline/relative-time";
import { playSound } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { OrderDetailDialog } from "./order-detail-dialog";
import { useDeepLink } from "@/hooks/use-deep-link";
import { OrderStatusChip } from "./order-status-chip";
import { ORDERS_POLL_MS } from "./use-orders-count";

/**
 * Online (Blink app) orders. Offline-aware: the list of each tab is a snapshot (`stores.orders.scope=<tab>`), refreshed every ~10 s while
 * online and visible. With no internet the last saved list stays readable under a plain warning (it may be out of date and new orders
 * cannot arrive), the polling stops, and accept / reject / ready / assign a rider are disabled: a customer is waiting for the answer.
 */
export function OrdersPageClient() {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const tx = t as unknown as (k: string, p?: Record<string, unknown>) => string;
  const online = useCanActOnline();
  const offline = useIsOffline(); // wording only: false while the first check is running (actions still key on `online`)
  const [scope, setScope] = useState<OrdersScope>(DEFAULT_ORDERS_SCOPE);
  const snap = useSnapshot<OrderView[]>(ordersKey(scope), () => loadOrders(scope), { minRole: "perm:online_orders" });
  const orders = snap.data ?? [];
  const error = snap.data ? null : snap.error;
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<OrderView | null>(null);
  const [rejecting, setRejecting] = useState<OrderView | null>(null);
  // /orders?order=<id>: open that order's detail dialog
  useDeepLink(
    "order",
    (id) => {
      const o = orders.find((x) => x.id === id);
      if (o) setSelected(o);
    },
    snap.data !== null
  );
  const refreshRef = useRef(snap.refresh);
  useEffect(() => {
    refreshRef.current = snap.refresh;
  });

  const load = async () => {
    setRefreshing(true);
    await snap.refresh();
    setRefreshing(false);
  };

  // Active orders refresh every ~10 s while the tab is visible AND there is internet; the saved copy is refetched when the
  // connection returns (useSnapshot does that). History is fetched once when its tab opens.
  useEffect(() => {
    if (scope !== "active") return;
    const id = setInterval(() => {
      if (shouldPollOrders({ online, hidden: document.hidden })) void refreshRef.current();
    }, ORDERS_POLL_MS);
    return () => clearInterval(id);
  }, [scope, online]);

  const onScope = (value: string) => setScope(value as OrdersScope);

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
    void load();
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
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={scope} onValueChange={onScope}>
            <TabsList>
              <TabsTrigger value="active">{t("orders.tab_active")}</TabsTrigger>
              <TabsTrigger value="history">{t("orders.tab_history")}</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button variant="outline" size="icon" onClick={() => void load()} aria-label={t("orders.refresh")}>
            <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
          </Button>
        </div>
      </div>

      {offline && (
        <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm" role="status">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">{tx("storesArea.orders.offline_title")}</p>
            <p>{snap.savedAt ? tx("storesArea.orders.offline_body", { when: relativeTime(snap.savedAt, language) }) : tx("storesArea.orders.offline_body_none")}</p>
          </div>
        </div>
      )}

      {snap.loading && (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
        </div>
      )}

      {!snap.data && snap.notSaved && !snap.error && <NotSavedYet onRetry={() => void load()} />}

      {error && (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center justify-between gap-3 p-4 text-sm text-destructive">
            <span>{t("orders.load_failed")}</span>
            <Button size="sm" variant="outline" onClick={() => void load()}>
              {t("orders.retry")}
            </Button>
          </CardContent>
        </Card>
      )}

      {!error && orders.length === 0 && !snap.loading && !snap.notSaved && (
        <div className="empty-state flex flex-col items-center gap-2 py-16 text-center text-muted-foreground">
          <PackageCheck className="h-10 w-10" />
          <p className="font-medium text-foreground">
            {scope === "active" ? t("orders.empty_active") : t("orders.empty_history")}
          </p>
          <p className="max-w-sm text-sm">{t("orders.empty_hint")}</p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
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
                    <span className="min-w-0 truncate font-semibold">{order.ref}</span>
                    <span className="shrink-0"><OrderStatusChip stage={order.stage} /></span>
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
                    <span className="min-w-0 truncate text-xs text-muted-foreground">
                      {riderLine(order) ?? (order.deliveryMode === "own" ? t("orders.delivery_own") : t("orders.delivery_blink"))}
                    </span>
                    <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums">{formatCurrency(order.total)}</span>
                  </div>
                </button>

                {order.stage === "pending" && (
                  <div className="flex gap-2">
                    <Button className="flex-1" disabled={busy || !online} onClick={() => act(order, "accept")}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                      {t("orders.accept")}
                    </Button>
                    <Button variant="outline" className="flex-1" disabled={busy || !online} onClick={() => setRejecting(order)}>
                      <X className="h-4 w-4" />
                      {t("orders.reject")}
                    </Button>
                  </div>
                )}
                {deliveryPhase(order) === "assign" && (
                  <Button className="w-full" variant="outline" disabled={!online} onClick={() => setSelected(order)}>
                    <Bike className="h-4 w-4" />
                    {t("orders.card.assign" as never)}
                  </Button>
                )}
                {order.stage === "accepted" && (
                  <Button className="w-full" disabled={busy || !online} onClick={() => act(order, "ready")}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageCheck className="h-4 w-4" />}
                    {t("orders.mark_ready")}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <OrderDetailDialog order={selected} onClose={() => setSelected(null)} onChanged={() => void load()} offline={!online} />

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
