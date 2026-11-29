"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, ExternalLink, Loader2, XCircle } from "lucide-react";

import { cancelPayment, getPayment } from "@/app/blink-cash/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import {
  POLL_MS,
  isBadPayment,
  paymentTone,
  shouldPoll,
  type ApiPayment,
} from "@/lib/blink/types/money";
import { cn } from "@/lib/utils";

import { InfoRow, TONE_ICON_BG, useMethodLabel } from "./shared";

/**
 * Where an online dues payment lands. Opens the gateway page (new tab), then
 * polls `GET /payments/{id}` every 2 s while it is pending (3 min cap, and
 * again whenever the tab regains focus) — the server re-checks the provider on
 * each read, so no webhook is needed. Cancel = `POST /payments/{id}/cancel`.
 */
export function PaymentStatusClient({ paymentId }: { paymentId: string }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const methodLabel = useMethodLabel();
  const router = useRouter();
  const params = useSearchParams();

  const [payment, setPayment] = useState<ApiPayment | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);

  const startedAt = useRef(0);
  const opened = useRef(false);
  const inflight = useRef(false);
  const statusRef = useRef<ApiPayment["status"] | undefined>(undefined);

  const load = useCallback(async () => {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const res = await getPayment(paymentId);
      if (res.ok) {
        statusRef.current = res.data.status;
        setPayment(res.data);
        setLoadError(false);
      } else {
        setLoadError(true);
      }
    } finally {
      inflight.current = false;
      setLoading(false);
    }
  }, [paymentId]);

  const openCheckout = useCallback((url: string) => {
    const w = window.open(url, "_blank", "noopener,noreferrer");
    setPopupBlocked(!w);
  }, []);

  // First load + polling window.
  useEffect(() => {
    startedAt.current = Date.now();
    void load();
    const timer = setInterval(() => {
      if (!shouldPoll(statusRef.current, startedAt.current)) {
        if (statusRef.current === "pending" || statusRef.current === undefined) setTimedOut(true);
        return;
      }
      void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  // Back from the bank's page: look again right away.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [load]);

  // Right after paying: open the gateway page once.
  useEffect(() => {
    if (opened.current || params.get("open") !== "1") return;
    if (payment?.status === "pending" && payment.checkout_url) {
      opened.current = true;
      const url = payment.checkout_url;
      // Deferred: not a user gesture, so a blocker may refuse it (the button below is the fallback).
      setTimeout(() => openCheckout(url), 0);
      router.replace(`/blink-cash/payments/${encodeURIComponent(paymentId)}`);
    }
  }, [payment, params, openCheckout, router, paymentId]);

  const recheck = () => {
    startedAt.current = Date.now();
    setTimedOut(false);
    setLoading(true);
    void load();
  };

  const doCancel = async () => {
    setCancelling(true);
    const res = await cancelPayment(paymentId);
    if (res.ok) {
      statusRef.current = res.data.status;
      setPayment(res.data);
    } else {
      // Settled meanwhile (e.g. paid): show what it is now.
      await load();
    }
    setCancelling(false);
  };

  const status = payment?.status ?? "pending";
  const bad = isBadPayment(status);
  const pendingSpinner = status === "pending" && !loadError && !timedOut;

  const title = loadError && !payment
    ? t("money.pay_status_load_failed_title")
    : t(`money.pay_status_${status}_title` as never);
  const subtitle = loadError && !payment
    ? t("money.pay_status_load_failed_body")
    : status === "pending" && timedOut
      ? t("money.pay_status_pending_slow")
      : t(`money.pay_status_${status}_subtitle` as never);

  const tone = loadError && !payment ? "destructive" : paymentTone(status);

  return (
    <div className="mx-auto w-full max-w-xl space-y-6 p-4 md:p-6">
      <div className="flex flex-col items-center gap-3 pt-6 text-center">
        {payment?.test_mode && (
          <span className="rounded-full bg-warning/20 px-3 py-1 text-xs font-bold text-warning-foreground dark:text-warning">
            {t("money.pay_status_test_mode")}
          </span>
        )}
        <span className={cn("flex h-24 w-24 items-center justify-center rounded-full", TONE_ICON_BG[tone])}>
          {loading && !payment ? (
            <Loader2 className="h-10 w-10 animate-spin" aria-hidden />
          ) : pendingSpinner ? (
            <Loader2 className="h-10 w-10 animate-spin" aria-hidden />
          ) : status === "paid" ? (
            <CheckCircle2 className="h-11 w-11" aria-hidden />
          ) : bad || loadError ? (
            <XCircle className="h-11 w-11" aria-hidden />
          ) : (
            <Clock className="h-11 w-11" aria-hidden />
          )}
        </span>
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="max-w-md text-sm text-muted-foreground" aria-live="polite">
          {subtitle}
        </p>
      </div>

      {payment && !loadError && (
        <Card className="space-y-1 p-5">
          <InfoRow label={t("money.pay_status_amount_charged")} strong>
            {payment.currency === "DZD"
              ? formatCurrency(payment.amount)
              : `${payment.amount} ${payment.currency}`}
            {payment.base_amount != null && ` (${formatCurrency(payment.base_amount)})`}
          </InfoRow>
          <InfoRow label={t("money.pay_status_method")}>{methodLabel(payment.method)}</InfoRow>
        </Card>
      )}

      <div className="flex flex-col gap-2">
        {loadError && !payment && (
          <Button className="rounded-full" size="lg" onClick={recheck}>
            {t("money.retry")}
          </Button>
        )}

        {payment && status === "pending" && (
          <>
            {timedOut && (
              <Button className="rounded-full" size="lg" onClick={recheck}>
                {t("money.pay_status_check_again")}
              </Button>
            )}
            {payment.checkout_url && (
              <>
                {popupBlocked && (
                  <p className="text-center text-xs text-muted-foreground">
                    {t("money.pay_status_popup_blocked")}
                  </p>
                )}
                <Button
                  className="rounded-full"
                  size="lg"
                  variant={timedOut ? "outline" : "default"}
                  onClick={() => openCheckout(payment.checkout_url as string)}
                >
                  <ExternalLink className="me-2 h-4 w-4" aria-hidden />
                  {t("money.pay_status_reopen")}
                </Button>
              </>
            )}
            <Button
              className="rounded-full"
              size="lg"
              variant="secondary"
              disabled={cancelling}
              onClick={() => setConfirmCancel(true)}
            >
              {cancelling && <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden />}
              {t("money.pay_status_cancel")}
            </Button>
          </>
        )}

        {payment && status === "paid" && (
          <Button asChild className="rounded-full" size="lg">
            <Link href="/blink-cash">{t("money.pay_status_continue")}</Link>
          </Button>
        )}

        {payment && bad && (
          <>
            <Button asChild className="rounded-full" size="lg">
              <Link href="/blink-cash/pay">{t("money.pay_status_try_again")}</Link>
            </Button>
            <Button asChild className="rounded-full" size="lg" variant="outline">
              <Link href="/blink-cash">{t("money.back_to_cash")}</Link>
            </Button>
          </>
        )}
      </div>

      <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("money.pay_status_cancel_title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("money.pay_status_cancel_body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("money.pay_status_cancel_keep")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void doCancel()}
            >
              {t("money.pay_status_cancel")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
