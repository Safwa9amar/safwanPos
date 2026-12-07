"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Ban, Loader2 } from "lucide-react";

import { getOrderDetail } from "@/app/orders/actions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCurrency } from "@/hooks/use-currency";
import { useIsOffline } from "@/hooks/use-is-offline";
import { useTranslation } from "@/hooks/use-translation";
import { toLocaleTag } from "@/lib/money";
import type { AssignMode } from "@/lib/blink/types/orders";
import { hasPendingRequest, refetchDelay } from "@/lib/order-delivery";
import type { OrderDetailView, OrderView } from "@/lib/orders";
import { cn } from "@/lib/utils";
import { OrderDeliverySection } from "./order-delivery-section";
import { OrderRiderPicker } from "./order-rider-picker";
import { OrderStatusChip } from "./order-status-chip";
import { ORDERS_POLL_MS } from "./use-orders-count";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/**
 * One order: customer, lines, totals, the step timeline and the delivery block (assign a rider,
 * wait for the rider's answer, hand over). Loads the detail when opened and keeps it fresh every
 * ~10 s (sooner around a rider request's deadline) so the rider's answer shows up by itself.
 */
export function OrderDetailDialog({
  order,
  onClose,
  initialPane,
  onChanged,
  offline = false,
}: {
  order: OrderView | null;
  onClose: () => void;
  /** Open straight on a rider picker (the card's "Assign a rider"). */
  initialPane?: AssignMode | null;
  /** The order changed here (rider request, hand-over): the list refetches. */
  onChanged?: () => void;
  /** No internet: show the saved row only (no detail fetch, no delivery actions): a rider request or hand-over needs the server now. */
  offline?: boolean;
}) {
  const { t, language } = useTranslation();
  const tx = t as unknown as Tx;
  const { formatCurrency } = useCurrency();
  const reallyOffline = useIsOffline(); // the "no internet" wording only once Blink was found unreachable (`offline` also covers "not checked yet")
  const [detail, setDetail] = useState<OrderDetailView | null>(null);
  const [failed, setFailed] = useState(false);
  const [pane, setPane] = useState<AssignMode | null>(null);
  const changedRef = useRef(onChanged);
  useEffect(() => {
    changedRef.current = onChanged;
  }, [onChanged]);

  const id = order?.id;
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    setDetail(null);
    setFailed(false);
    setPane(id ? (initialPane ?? null) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!id || offline) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      if (document.hidden) {
        timer = setTimeout(run, ORDERS_POLL_MS);
        return;
      }
      const res = await getOrderDetail(id);
      if (!alive) return;
      let deadline: number | null = null;
      if ("order" in res) {
        setDetail(res.order);
        setFailed(false);
        if (hasPendingRequest(res.order) && res.order.offer?.expiresAt) deadline = Date.parse(res.order.offer.expiresAt);
      } else {
        setFailed(true);
      }
      timer = setTimeout(run, refetchDelay(deadline, Date.now(), ORDERS_POLL_MS));
    };
    void run();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [id, tick, offline]);

  // The list row already has everything but the customer phone and the timeline.
  const view = detail ?? order;
  const afterChange = () => {
    reload();
    changedRef.current?.();
  };
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(toLocaleTag(language), { dateStyle: "medium", timeStyle: "short" });

  return (
    <Dialog open={!!order} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[min(90dvh,calc(var(--vvh,100dvh)-1rem))] w-[calc(100vw-1.5rem)] overflow-y-auto sm:max-w-lg">
        {view && (
          <>
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2">
                {t("orders.order_ref", { ref: view.ref })}
                <OrderStatusChip stage={view.stage} />
              </DialogTitle>
              <DialogDescription>{fmt(view.createdAt)}</DialogDescription>
            </DialogHeader>

            {pane && !offline ? (
              <OrderRiderPicker
                order={view}
                mode={pane}
                onBack={() => setPane(null)}
                onDone={() => {
                  setPane(null);
                  afterChange();
                }}
              />
            ) : (
            <div className="space-y-4 text-sm">
              {offline ? (
                reallyOffline && <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs">{tx("storesArea.orders.detail_offline")}</p>
              ) : (
                <OrderDeliverySection
                  order={view}
                  detail={detail}
                  onPick={setPane}
                  onChanged={afterChange}
                />
              )}

              {(view.stage === "rejected" || view.stage === "canceled") && (
                <div className="flex gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3">
                  <Ban className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  <div className="space-y-1">
                    {view.rejectReason !== "too_busy" && (
                      <p className="font-medium text-destructive">{tx("orders.cancelled.title")}</p>
                    )}
                    {view.rejectReason === "too_busy" ? (
                      <>
                        <p>{tx("orders.handover.title")}</p>
                        <p className="text-xs text-muted-foreground">{tx("orders.handover.text")}</p>
                      </>
                    ) : (
                      <>
                        {view.rejectReason && (
                          <p>{tx(`orders.cancelled.text_${view.rejectReason}`)}</p>
                        )}
                        <p className="text-xs text-muted-foreground">{tx("orders.cancelled.refund")}</p>
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 rounded-lg bg-muted/50 p-3 min-[420px]:grid-cols-2">
                <Field label={t("orders.customer")} value={view.customerName ?? t("orders.unknown_customer")} />
                <Field
                  label={t("orders.delivery")}
                  value={view.deliveryMode === "own" ? t("orders.delivery_own") : t("orders.delivery_blink")}
                />
                {detail && !detail.contactsHidden && detail.customerPhone && (
                  <Field label={t("orders.phone")} value={<span dir="ltr">{detail.customerPhone}</span>} />
                )}
                {view.address && <Field label={t("orders.address")} value={view.address} />}
                {view.riderName && <Field label={t("orders.rider")} value={view.riderName} />}
              </div>

              {view.rejectReason && (
                <p className="text-destructive">
                  {t("orders.rejected_because", { reason: t(`orders.reject_reason.${view.rejectReason}` as never) })}
                </p>
              )}

              <ul className="divide-y rounded-lg border">
                {view.items.map((line, i) => (
                  <li key={i} className="p-3">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 break-words font-medium">
                        {line.quantity} × {line.name}
                      </span>
                      <span className="shrink-0 tabular-nums">{formatCurrency(line.lineTotal)}</span>
                    </div>
                    {line.packItems.length > 0 && (
                      <ul className="mt-1 ps-4 text-xs text-muted-foreground">
                        {line.packItems.map((p, j) => (
                          <li key={j}>
                            {p.quantity * line.quantity}
                            {p.freeQty > 0 ? ` + ${p.freeQty * line.quantity} ${t("orders.free")}` : ""} × {p.name}
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>

              <dl className="space-y-1">
                <Row label={t("orders.subtotal")} value={formatCurrency(view.subtotal)} />
                {view.discount > 0 && <Row label={t("orders.discount")} value={`- ${formatCurrency(view.discount)}`} />}
                <Row label={t("orders.total")} value={formatCurrency(view.total)} strong />
              </dl>

              {failed && !offline && <p className="text-xs text-muted-foreground">{t("orders.detail_failed")}</p>}
              {!detail && !failed && !offline && (
                <Loader2 className="mx-auto h-4 w-4 animate-spin text-muted-foreground" aria-label={t("orders.loading")} />
              )}

              {detail && detail.timeline.length > 0 && (
                <ol className="space-y-2 border-s ps-4">
                  {detail.timeline.map((step) => (
                    <li key={step.key} className={cn("relative", !step.at && "text-muted-foreground")}>
                      <span
                        className={cn(
                          "absolute -start-[21px] top-1.5 h-2 w-2 rounded-full",
                          step.at ? "bg-primary" : "bg-border"
                        )}
                      />
                      <span className="font-medium">{t(`orders.timeline.${step.key}` as never)}</span>
                      {step.at && <span className="ms-2 text-xs text-muted-foreground">{fmt(step.at)}</span>}
                    </li>
                  ))}
                </ol>
              )}
            </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="break-words font-medium">{value}</p>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", strong && "border-t pt-2 text-base font-semibold")}>
      <dt className={strong ? undefined : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}
