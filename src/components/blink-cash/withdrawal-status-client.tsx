"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";

import { cancelWithdrawal, getWithdrawal } from "@/app/blink-cash/wallet-actions";
import { Ltr } from "@/components/flexy/shared";
import { OnlineAction, useServicesOnline } from "@/components/services/online-action";
import { ServicesLoading } from "@/components/services/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useRouteId } from "@/hooks/use-route-id";
import { useCashWallet } from "@/hooks/use-services-data";
import { useTranslation } from "@/hooks/use-translation";
import { CASH_POLL_MS, clock, secondsLeft, shortRef, withdrawQrPayload, type ApiCashTx } from "@/lib/blink/types/cash-wallet";
import { cn } from "@/lib/utils";

import { InfoRow, LoadError, PageHeader, useDateFormat } from "./shared";

/**
 * /blink-cash/withdrawals/<id> — a withdrawal request. While it waits: the QR the agent scans, the time left, cancel. Then what
 * happened: cash handed over (completed), cancelled, expired, or reversed by Blink. The status is asked from Blink every few
 * seconds while the request waits; nothing here is saved or queued.
 */
export function WithdrawalStatusClient() {
  const id = useRouteId("/blink-cash/withdrawals");
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const fmtDate = useDateFormat();
  const online = useServicesOnline();
  const wallet = useCashWallet();
  const [tx, setTx] = useState<ApiCashTx | null>(null);
  const [loadFailed, setLoadFailed] = useState<"not_found" | "error" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [cancelling, setCancelling] = useState(false);
  const [cancelNote, setCancelNote] = useState<string | null>(null);
  const settledRef = useRef(false);
  const refreshWallet = wallet.refresh;

  const live = tx?.status === "pending";

  // The balance on the Blink Cash page changes when the request ends: refresh its saved copy once.
  const onSettled = useCallback(() => {
    if (settledRef.current) return;
    settledRef.current = true;
    void refreshWallet();
  }, [refreshWallet]);

  useEffect(() => {
    if (!id || !online) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const r = await getWithdrawal(id);
      if (stop) return;
      if (r.ok) {
        setTx(r.data);
        setLoadFailed(null);
        if (r.data.status !== "pending" && r.data.status !== "review") return onSettled();
      } else if (r.code !== "network") {
        // A refusal is final (not found / not this account's); a network fault keeps trying.
        setLoadFailed(r.code === "not_found" ? "not_found" : "error");
        return;
      }
      timer = setTimeout(() => void tick(), CASH_POLL_MS);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [id, online, attempt, onSettled]);

  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);

  const cancel = async () => {
    if (!tx) return;
    setCancelling(true);
    setCancelNote(null);
    const r = await cancelWithdrawal(tx.id);
    setCancelling(false);
    if (r.ok) {
      setTx(r.data);
      onSettled();
      return;
    }
    if (r.code === "agent_processing") setCancelNote(t("money.withdraw_cancel_agent_busy", { seconds: Math.max(1, Math.ceil(r.retryAfter ?? 60)) }));
    else if (r.code === "not_pending") setAttempt((n) => n + 1);
    else setCancelNote(t("money.withdraw_cancel_failed"));
  };

  const header = <PageHeader title={t("money.withdraw_status_title")} backHref="/blink-cash" backLabel={t("money.back_to_cash")} />;
  const frame = "mx-auto w-full max-w-xl space-y-6 p-4 md:p-6";

  if (!tx) {
    return (
      <div className={frame}>
        {header}
        {loadFailed ? (
          <LoadError message={t(loadFailed === "not_found" ? "money.withdraw_not_found" : "money.wallet_load_error")} retryLabel={t("money.retry")} onRetry={() => setAttempt((n) => n + 1)} />
        ) : !online ? (
          <p className="rounded-2xl border bg-muted/40 p-4 text-sm text-muted-foreground">{t("services.needs.withdrawStatus")}</p>
        ) : (
          <ServicesLoading />
        )}
      </div>
    );
  }

  const left = live ? secondsLeft(tx.expires_at, now) : null;
  const expired = tx.status === "cancelled" && tx.cancel_reason === "expired";
  const state: "pending" | "review" | "completed" | "expired" | "cancelled" | "reversed" =
    tx.status === "pending" || tx.status === "review" || tx.status === "completed" || tx.status === "reversed" ? tx.status : expired ? "expired" : "cancelled";
  const good = state === "completed";
  const bad = state === "cancelled" || state === "expired" || state === "reversed";
  const Icon = good ? CheckCircle2 : bad ? XCircle : Clock;

  return (
    <div className={frame}>
      {header}

      <Card className="space-y-5 p-5 sm:p-6">
        <div className="flex items-start gap-3" role="status" aria-live="polite">
          <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", good ? "bg-success/15 text-success" : bad ? "bg-destructive/15 text-destructive" : "bg-warning/20 text-warning-foreground dark:text-warning")}>
            <Icon className="h-6 w-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-lg font-bold">{String(t(`money.withdraw_state_${state}_title` as never))}</p>
            <p className="text-sm text-muted-foreground">{String(t(`money.withdraw_state_${state}_body` as never, { amount: formatCurrency(tx.total) } as never))}</p>
          </div>
        </div>

        {live && tx.pending_id && (
          <div className="flex flex-col items-center gap-3">
            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <QRCodeSVG value={withdrawQrPayload(tx.pending_id)} size={220} level="M" aria-label={t("money.withdraw_qr_label")} />
            </div>
            {left != null && (
              <p className={cn("text-sm font-semibold tabular-nums", left <= 60 ? "text-destructive" : "text-muted-foreground")}>
                {t("money.withdraw_expires_in")} <Ltr>{clock(left)}</Ltr>
              </p>
            )}
            {tx.scanned_at && (
              <p className="inline-flex items-center gap-2 text-sm font-medium text-primary">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                {t("money.withdraw_scanned")}
              </p>
            )}
            {!online && <p className="text-xs text-muted-foreground">{t("services.needs.withdrawStatus")}</p>}
          </div>
        )}

        <div className="divide-y">
          <InfoRow label={t("money.wallet_detail_request")}>
            <Ltr>{shortRef(tx.id)}</Ltr>
          </InfoRow>
          <InfoRow label={t("money.withdraw_from_wallet")}>
            <Ltr>{formatCurrency(tx.amount)}</Ltr>
          </InfoRow>
          <InfoRow label={t("money.withdraw_fee")}>
            <Ltr>{formatCurrency(tx.fees)}</Ltr>
          </InfoRow>
          <InfoRow label={t(good ? "money.wallet_detail_cash_received" : "money.withdraw_you_receive")} strong>
            <Ltr>{formatCurrency(tx.total)}</Ltr>
          </InfoRow>
          <InfoRow label={t("money.wallet_detail_date")}>{fmtDate(tx.created_at)}</InfoRow>
          {tx.completed_at && <InfoRow label={t("money.withdraw_completed_at")}>{fmtDate(tx.completed_at)}</InfoRow>}
          {tx.cancelled_at && <InfoRow label={t("money.withdraw_cancelled_at")}>{fmtDate(tx.cancelled_at)}</InfoRow>}
        </div>

        {cancelNote && (
          <p role="alert" className="text-sm text-destructive">
            {cancelNote}
          </p>
        )}

        {live ? (
          <OnlineAction messageKey="services.needs.withdrawCancel">
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="w-full rounded-full" disabled={cancelling}>
                  {cancelling && <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden />}
                  {t("money.withdraw_cancel")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("money.withdraw_cancel_title")}</AlertDialogTitle>
                  <AlertDialogDescription>{t("money.withdraw_cancel_body")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{t("money.withdraw_cancel_keep")}</AlertDialogCancel>
                  <AlertDialogAction onClick={() => void cancel()}>{t("money.withdraw_cancel")}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </OnlineAction>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button asChild className="flex-1 rounded-full">
              <Link href="/blink-cash">{t("money.back_to_cash")}</Link>
            </Button>
            {bad && state !== "reversed" && (
              <Button asChild variant="outline" className="flex-1 rounded-full">
                <Link href="/blink-cash/withdraw">{t("money.withdraw_again")}</Link>
              </Button>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
