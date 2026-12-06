"use client";

import Link from "next/link";
import { CheckCircle2, Loader2, Printer, XCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { getFlexyOrder } from "@/app/flexy/actions";
import { useServicesOnline } from "@/components/services/online-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { usePrintFlexy } from "@/hooks/use-print-flexy";
import { useTranslation } from "@/hooks/use-translation";
import type { FlexyOrder } from "@/lib/blink/types/flexy";
import { formatLocalNumber, isOpenStatus, POLL_MAX_MS, POLL_MS } from "@/lib/flexy";

import { ErrorNote, Ltr } from "./shared";

/**
 * The live status of a top-up: spinner while pending, then Sent or Failed (refunded). Polls the order every 3 s for up
 * to 2 minutes; after that it says "we'll keep checking" (the server keeps reconciling) and links to the history.
 */
export function OrderStatus({
  initial,
  shopName,
  onNew,
  onOrder,
}: {
  initial: FlexyOrder;
  shopName?: string | null;
  onNew: () => void;
  /** Tell the page the order changed (balance refresh after a refund). */
  onOrder?: (o: FlexyOrder) => void;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const print = usePrintFlexy();
  const [order, setOrder] = useState(initial);
  const [gaveUp, setGaveUp] = useState(false);
  const started = useRef(0);
  const onOrderRef = useRef(onOrder);
  useEffect(() => {
    started.current = Date.now();
  }, []);
  useEffect(() => {
    onOrderRef.current = onOrder;
  });
  const open = isOpenStatus(order.status);
  const online = useServicesOnline();

  const poll = useCallback(async () => {
    const r = await getFlexyOrder(initial.id);
    if (r.ok) {
      setOrder(r.data);
      onOrderRef.current?.(r.data);
    }
  }, [initial.id]);

  useEffect(() => {
    // No polling offline (nothing to ask); it starts again, and looks right away, when the connection returns.
    if (!open || gaveUp || !online) return;
    const timer = setInterval(() => {
      if (Date.now() - started.current >= POLL_MAX_MS) {
        setGaveUp(true);
        return;
      }
      void poll();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [open, gaveUp, poll, online]);

  // The connection came back: look right away instead of waiting for the next tick.
  const wasOffline = useRef(false);
  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      return;
    }
    if (wasOffline.current) {
      wasOffline.current = false;
      if (open) void poll();
    }
  }, [online, open, poll]);

  const sent = order.status === "sent";
  const failed = !open && !sent;

  return (
    <Card className="mx-auto w-full max-w-xl space-y-5 p-6 text-center">
      {open ? (
        <Loader2 className="mx-auto h-14 w-14 animate-spin text-primary" aria-hidden />
      ) : sent ? (
        <CheckCircle2 className="mx-auto h-14 w-14 text-success" aria-hidden />
      ) : (
        <XCircle className="mx-auto h-14 w-14 text-destructive" aria-hidden />
      )}

      <div className="space-y-1">
        <h2 className="text-2xl font-bold">
          {open ? t("flexy.status.sending") : sent ? t("flexy.status.done") : t("flexy.status.failedTitle")}
        </h2>
        <p className="text-muted-foreground">
          {open && !gaveUp && t("flexy.status.sendingHint")}
          {open && gaveUp && t("flexy.status.keepChecking")}
          {sent && t("flexy.status.doneHint")}
          {failed && t("flexy.status.refundedHint", { amount: formatCurrency(order.price) })}
        </p>
      </div>

      <div className="rounded-2xl bg-muted/50 p-4 text-start text-sm">
        <div className="flex justify-between gap-4 py-1">
          <span className="text-muted-foreground">{t("flexy.number")}</span>
          <Ltr className="text-lg font-bold tabular-nums">{formatLocalNumber(order.phone ?? "")}</Ltr>
        </div>
        <div className="flex justify-between gap-4 py-1">
          <span className="text-muted-foreground">{t("flexy.operator")}</span>
          <span className="font-semibold uppercase">{order.operator}</span>
        </div>
        <div className="flex justify-between gap-4 py-1">
          <span className="text-muted-foreground">{t("flexy.amount")}</span>
          <Ltr className="font-bold tabular-nums">{formatCurrency(order.face_value)}</Ltr>
        </div>
      </div>

      {failed && <ErrorNote code={order.error_code} message={order.error_message} />}

      <div className="flex flex-wrap justify-center gap-3">
        {sent && (
          <Button variant="outline" onClick={() => void print(order, { shopName })}>
            <Printer className="me-2 h-4 w-4" aria-hidden />
            {t("flexy.print.action")}
          </Button>
        )}
        {open && gaveUp && (
          <Button asChild variant="outline">
            <Link href="/flexy/history">{t("flexy.status.openHistory")}</Link>
          </Button>
        )}
        <Button onClick={onNew} className="min-w-40">
          {t("flexy.status.newTopup")}
        </Button>
      </div>
    </Card>
  );
}
