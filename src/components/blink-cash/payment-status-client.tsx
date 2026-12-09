"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, ExternalLink, Loader2, XCircle } from "lucide-react";

import { cancelPayment } from "@/app/blink-cash/actions";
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
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { AsOfNote } from "@/components/services/as-of-note";
import { OnlineAction, useServicesOnline } from "@/components/services/online-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useRouteId } from "@/hooks/use-route-id";
import { usePayment } from "@/hooks/use-services-data";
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
export function PaymentStatusClient() {
  // The id comes from the URL on the client: one cached shell answers every payment.
  const paymentId = useRouteId("/blink-cash/payments");
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const methodLabel = useMethodLabel();
  const router = useRouter();
  const params = useSearchParams();
  const online = useServicesOnline();

  const snap = usePayment(paymentId);
  const [cancelled, setCancelled] = useState<ApiPayment | null>(null);
  const payment = cancelled && cancelled.id === paymentId ? cancelled : snap.data;
  const loading = !paymentId || snap.loading;
  const loadError = !!snap.error && !snap.data;
  const [timedOut, setTimedOut] = useState(false);
  // Bumped by "check again" to start a new polling window (the timer stops itself when it ends).
  const [pollRun, setPollRun] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);

  const startedAt = useRef(0);
  const opened = useRef(false);
  const statusRef = useRef<ApiPayment["status"] | undefined>(undefined);
  const refreshRef = useRef(snap.refresh);
  useEffect(() => {
    statusRef.current = payment?.status;
    refreshRef.current = snap.refresh;
  });

  const load = useCallback(async () => {
    await refreshRef.current();
  }, []);

  const openCheckout = useCallback((url: string) => {
    // With the "noopener" feature window.open ALWAYS returns null, so it cannot tell a blocked popup from an opened one.
    // Open without it (a blocker then returns null) and cut the link to this page by hand.
    const w = window.open(url, "_blank");
    if (w) {
      try {
        w.opener = null;
      } catch {
        // cross-origin access can refuse; the tab is still open
      }
    }
    setPopupBlocked(!w);
  }, []);

  // Polling window: only while online (offline there is nothing to ask; it starts again, with a fresh look, when the connection returns).
  // The timer stops for good once the payment is settled or the window ran out ("check again" opens a new one).
  const settled = !!payment && payment.status !== "pending";
  useEffect(() => {
    if (!online || !paymentId || settled) return;
    startedAt.current = Date.now();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTimedOut(false);
    const timer = setInterval(() => {
      if (!shouldPoll(statusRef.current, startedAt.current)) {
        clearInterval(timer);
        if (statusRef.current === "pending" || statusRef.current === undefined) setTimedOut(true);
        return;
      }
      void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load, online, paymentId, settled, pollRun]);

  // Back from the bank's page: look again right away (online only).
  useEffect(() => {
    if (!online) return;
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [load, online]);

  // Right after paying: open the gateway page once.
  useEffect(() => {
    if (opened.current || params.get("open") !== "1" || !paymentId || !online) return;
    if (payment?.status === "pending" && payment.checkout_url && !snap.fromCache) {
      opened.current = true;
      const url = payment.checkout_url;
      // Deferred: not a user gesture, so a blocker may refuse it (the button below is the fallback).
      setTimeout(() => openCheckout(url), 0);
      router.replace(`/blink-cash/payments/${encodeURIComponent(paymentId)}`);
    }
  }, [payment, params, openCheckout, router, paymentId, online, snap.fromCache]);

  const recheck = () => {
    setPollRun((n) => n + 1);
    void load();
  };

  const doCancel = async () => {
    if (!paymentId) return;
    setCancelling(true);
    const res = await cancelPayment(paymentId);
    if (res.ok) {
      setCancelled(res.data);
      void load();
    } else {
      // Settled meanwhile (e.g. paid): show what it is now.
      await load();
    }
    setCancelling(false);
  };

  if (!loading && !payment && snap.notSaved) {
    return (
      <div className="mx-auto w-full max-w-xl space-y-6 p-4 md:p-6">
        <NotSavedYet onRetry={() => void snap.refresh()} />
      </div>
    );
  }

  const status = payment?.status ?? "pending";
  const bad = isBadPayment(status);
  // Offline the saved status is only the last one known: no spinner, the "as of" line says so.
  const pendingSpinner = status === "pending" && !loadError && !timedOut && online;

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

      <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} />
      {/* A payment saved as pending may have been paid since: never show it as current. */}
      <AsOfNote savedAt={snap.savedAt} fromCache={snap.fromCache} kind="status" />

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
              <OnlineAction messageKey="services.needs.recheck">
                <Button className="rounded-full" size="lg" onClick={recheck}>
                  {t("money.pay_status_check_again")}
                </Button>
              </OnlineAction>
            )}
            {payment.checkout_url && (
              <>
                {popupBlocked && (
                  <p className="text-center text-xs text-muted-foreground">
                    {t("money.pay_status_popup_blocked")}
                  </p>
                )}
                <OnlineAction messageKey="services.needs.checkout">
                  <Button
                    className="rounded-full"
                    size="lg"
                    variant={timedOut ? "outline" : "default"}
                    onClick={() => openCheckout(payment.checkout_url as string)}
                  >
                    <ExternalLink className="me-2 h-4 w-4" aria-hidden />
                    {t("money.pay_status_reopen")}
                  </Button>
                </OnlineAction>
              </>
            )}
            <OnlineAction messageKey="services.needs.cancel">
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
            </OnlineAction>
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
