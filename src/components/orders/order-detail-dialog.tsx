"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { getOrderDetail } from "@/app/orders/actions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { toLocaleTag } from "@/lib/money";
import type { OrderDetailView, OrderView } from "@/lib/orders";
import { cn } from "@/lib/utils";
import { OrderStatusChip } from "./order-status-chip";

/** One order: customer, lines, totals and the step timeline. Loads the detail when opened. */
export function OrderDetailDialog({ order, onClose }: { order: OrderView | null; onClose: () => void }) {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [detail, setDetail] = useState<OrderDetailView | null>(null);
  const [failed, setFailed] = useState(false);

  const id = order?.id;
  useEffect(() => {
    setDetail(null);
    setFailed(false);
    if (!id) return;
    let alive = true;
    void getOrderDetail(id).then((res) => {
      if (!alive) return;
      if ("order" in res) setDetail(res.order);
      else setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [id]);

  // The list row already has everything but the customer phone and the timeline.
  const view = detail ?? order;
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString(toLocaleTag(language), { dateStyle: "medium", timeStyle: "short" });

  return (
    <Dialog open={!!order} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {view && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {t("orders.order_ref", { ref: view.ref })}
                <OrderStatusChip stage={view.stage} />
              </DialogTitle>
              <DialogDescription>{fmt(view.createdAt)}</DialogDescription>
            </DialogHeader>

            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3">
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
                      <span className="font-medium">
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

              {failed && <p className="text-xs text-muted-foreground">{t("orders.detail_failed")}</p>}
              {!detail && !failed && (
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
      <p className="truncate font-medium">{value}</p>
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
