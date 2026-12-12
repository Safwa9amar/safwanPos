"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Lock, QrCode } from "lucide-react";

import { createWithdrawal, quoteWithdrawal, type WithdrawQuote } from "@/app/blink-cash/wallet-actions";
import { Ltr } from "@/components/flexy/shared";
import { NeedsInternet } from "@/components/offline/needs-internet";
import { ServicesLoading } from "@/components/services/skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSync } from "@/context/sync-context";
import { useCurrency } from "@/hooks/use-currency";
import { useCashWallet } from "@/hooks/use-services-data";
import { useTranslation } from "@/hooks/use-translation";
import { CASH_MAX_FALLBACK, CASH_MIN_FALLBACK, checkWithdrawAmount, type WithdrawFailure } from "@/lib/blink/types/cash-wallet";
import { newClientRef } from "@/lib/blink/types/money";
import { parseAmount } from "@/lib/flexy-wallet";
import { canUseOnlineOnly } from "@/lib/offline/online-only-controls";
import { cn } from "@/lib/utils";

import { InfoRow, LoadError, PageHeader } from "./shared";

/**
 * /blink-cash/withdraw — take cash out of the wallet at a Blink Cash agent. The owner types an amount and their PIN; Blink holds
 * the amount and answers a request whose QR any approved agent scans, then hands over the cash. Online only, never queued: the
 * form opens on a FRESH balance, and the same `client_ref` is re-sent when the outcome of a try is unknown.
 */
export function WithdrawClient() {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const router = useRouter();
  const usable = canUseOnlineOnly(useSync().state.connectivity);
  const wallet = useCashWallet();
  const [amountText, setAmountText] = useState("");
  const [pin, setPin] = useState("");
  const [quote, setQuote] = useState<{ amount: number; data: WithdrawQuote } | null>(null);
  // The amount whose fee could not be read (null = none failed).
  const [quoteFailedFor, setQuoteFailedFor] = useState<number | null>(null);
  const [failure, setFailure] = useState<WithdrawFailure | null>(null);
  const [pending, startTransition] = useTransition();
  // One key per attempt: kept while the outcome is unknown, renewed once the server answered (or the amount changed).
  const clientRef = useRef<string>("");
  // Makes `submit` run once even from a stale closure (Enter + click).
  const inFlight = useRef(false);

  const data = wallet.data;
  const fresh = !!data && !wallet.fromCache;
  const settings = data?.settings ?? null;
  const available = data?.balance.available ?? 0;
  const min = settings?.min_amount ?? CASH_MIN_FALLBACK;
  const max = settings?.max_amount ?? CASH_MAX_FALLBACK;
  const amount = parseAmount(amountText);
  const issue = checkWithdrawAmount(amount, available, settings);
  const valid = issue === null && amount !== null;

  // The fee is the server's: ask for it whenever the amount settles.
  useEffect(() => {
    if (!valid || amount === null) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const r = await quoteWithdrawal(amount);
      if (cancelled) return;
      if (r.ok) setQuote({ amount, data: r.data });
      else setQuoteFailedFor(amount);
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [amount, valid]);

  const header = <PageHeader title={t("money.withdraw_title")} subtitle={t("money.withdraw_subtitle")} backHref="/blink-cash" backLabel={t("money.back_to_cash")} />;
  const frame = (children: ReactNode) => <div className="mx-auto w-full max-w-xl space-y-6 p-4 md:p-6">{header}{children}</div>;

  if (!usable && !pending) return frame(<NeedsInternet title={t("money.withdraw_offline_title")} body={t("services.needs.withdraw")} />);
  if (wallet.loading || (!fresh && !wallet.error && !wallet.notSaved && usable)) return frame(<ServicesLoading />);
  if (!data || !fresh) return frame(<LoadError message={t("money.wallet_load_error")} retryLabel={t("money.retry")} onRetry={() => void wallet.refresh()} />);
  if (!data.canWithdraw) return frame(<p className="rounded-2xl border bg-muted/40 p-4 text-sm text-muted-foreground">{t("money.withdraw_unavailable")}</p>);
  if (data.balance.frozen) return frame(<p className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{t("money.wallet_frozen")}</p>);

  const liveQuote = quote && amount !== null && quote.amount === amount ? quote.data : null;
  const quoteFailed = !liveQuote && amount !== null && quoteFailedFor === amount;
  const pinValid = /^\d{4}$/.test(pin);
  const canSubmit = valid && pinValid && !pending;

  const issueText = (() => {
    if (!amountText) return null;
    switch (issue) {
      case "below_min":
        return t("money.withdraw_min", { amount: formatCurrency(min) });
      case "above_max":
        return t("money.withdraw_max", { amount: formatCurrency(max) });
      case "exceeds_available":
        return t("money.withdraw_exceeds", { amount: formatCurrency(available) });
      case "empty":
        return t("money.withdraw_amount_invalid");
      default:
        return null;
    }
  })();

  const failureText = (() => {
    if (!failure) return null;
    switch (failure.reason) {
      case "invalid_pin":
        return failure.attemptsLeft != null ? t("money.pin_wrong_attempts", { count: failure.attemptsLeft }) : t("money.pin_wrong");
      case "pin_locked":
        return t("money.pin_locked", { minutes: failure.minutes ?? 1 });
      case "pin_reset_required":
        return t("money.withdraw_pin_reset_required");
      case "pin_not_set_up":
        return t("money.withdraw_pin_not_set");
      case "pin_required":
        return t("money.withdraw_pin_required");
      case "insufficient_funds":
        return t("money.withdraw_insufficient");
      case "wallet_frozen":
        return t("money.wallet_frozen");
      case "limit_min":
        return t("money.withdraw_min", { amount: formatCurrency(failure.limit ?? min) });
      case "limit_max":
        return t("money.withdraw_max", { amount: formatCurrency(failure.limit ?? max) });
      case "limit_daily":
        return failure.limit != null ? t("money.withdraw_limit_daily", { limit: formatCurrency(failure.limit), used: formatCurrency(failure.used ?? 0) }) : t("money.withdraw_limit");
      case "limit_monthly":
        return failure.limit != null ? t("money.withdraw_limit_monthly", { limit: formatCurrency(failure.limit), used: formatCurrency(failure.used ?? 0) }) : t("money.withdraw_limit");
      case "invalid_amount":
      case "invalid_input":
        return t("money.withdraw_amount_invalid");
      case "client_ref_conflict":
        return t("money.withdraw_try_again");
      case "not_verified":
        return t("money.withdraw_not_verified");
      case "unavailable":
        return t("money.withdraw_unavailable");
      case "forbidden":
        return t("money.withdraw_forbidden");
      case "network":
        return t("money.withdraw_network");
      default:
        return t("money.withdraw_error");
    }
  })();
  const showForgotPin = failure?.reason === "invalid_pin" || failure?.reason === "pin_locked" || failure?.reason === "pin_reset_required";

  const submit = () => {
    if (!canSubmit || amount === null || inFlight.current) return;
    inFlight.current = true;
    if (!clientRef.current) clientRef.current = newClientRef();
    setFailure(null);
    startTransition(async () => {
      const r = await createWithdrawal({ amount, pin, clientRef: clientRef.current });
      inFlight.current = false;
      if (r.ok) {
        clientRef.current = "";
        void wallet.refresh();
        router.push(`/blink-cash/withdrawals/${r.transaction.id}`);
        return;
      }
      // The server answered: this key is spent. Unknown outcome: keep it, so a retry cannot hold the money twice.
      if (!r.retrySafe) clientRef.current = "";
      setPin("");
      setFailure(r);
    });
  };

  const setAmount = (text: string) => {
    setAmountText(text);
    setFailure(null);
    clientRef.current = "";
  };
  const quick = (settings?.quick_amounts ?? []).filter((q) => q >= min && q <= max && q <= available).slice(0, 5);

  return frame(
    <>
      <Card className="flex items-center justify-between gap-4 p-5">
        <span className="text-sm text-muted-foreground">{t("money.wallet_available")}</span>
        <span className="text-xl font-bold tabular-nums">
          <Ltr>{formatCurrency(available)}</Ltr>
        </span>
      </Card>

      <Card className="space-y-4 p-5">
        <Label htmlFor="withdraw-amount">{t("money.withdraw_amount")}</Label>
        {quick.length > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label={t("money.withdraw_amount")}>
            {quick.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setAmount(String(q))}
                className={cn(
                  "rounded-full border-2 px-4 py-2 text-sm font-bold transition",
                  amount === q ? "border-primary bg-primary/10 text-primary" : "border-border bg-card hover:bg-muted"
                )}
              >
                <Ltr>{formatCurrency(q)}</Ltr>
              </button>
            ))}
            <button type="button" onClick={() => setAmount(String(Math.floor(Math.min(available, max))))} className="rounded-full border-2 border-border bg-card px-4 py-2 text-sm font-bold transition hover:bg-muted">
              {t("money.withdraw_all")}
            </button>
          </div>
        )}
        <Input
          id="withdraw-amount"
          inputMode="numeric"
          dir="ltr"
          value={amountText}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d\s]/g, ""))}
          placeholder="5000"
          className="h-12 text-lg"
        />
        {issueText && <p className="text-xs text-destructive">{issueText}</p>}

        {valid && (
          <div className="rounded-2xl bg-muted/50 p-4" aria-live="polite">
            {liveQuote ? (
              <>
                <InfoRow label={t("money.withdraw_from_wallet")}>
                  <Ltr>{formatCurrency(amount)}</Ltr>
                </InfoRow>
                <InfoRow label={t("money.withdraw_fee")}>
                  <Ltr>{formatCurrency(liveQuote.fees)}</Ltr>
                </InfoRow>
                <InfoRow label={t("money.withdraw_you_receive")} strong>
                  <Ltr>{formatCurrency(liveQuote.total)}</Ltr>
                </InfoRow>
              </>
            ) : quoteFailed ? (
              <p className="text-sm text-muted-foreground">{t("money.withdraw_fee_unknown")}</p>
            ) : (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={t("flexy.wallet.loading")} />
            )}
          </div>
        )}
      </Card>

      <Card className="space-y-3 p-5">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-primary" aria-hidden />
          <Label htmlFor="withdraw-pin">{t("money.pin_label")}</Label>
        </div>
        <p className="text-sm text-muted-foreground">{t("money.withdraw_pin_hint")}</p>
        <Input
          id="withdraw-pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, "").slice(0, 4));
            setFailure(null);
          }}
          dir="ltr"
          maxLength={4}
          placeholder="••••"
          className="h-12 max-w-[12rem] text-center text-xl tracking-[0.5em]"
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
          }}
        />
        {failureText && (
          <p className="text-sm text-destructive" role="alert">
            {failureText}
          </p>
        )}
        {showForgotPin && (
          <Button asChild variant="link" className="h-auto p-0 text-sm">
            <Link href="/settings/profile?forgotPin=1">{t("money.pin_forgot_link")}</Link>
          </Button>
        )}
        {failure?.reason === "pin_not_set_up" && (
          <Button asChild variant="outline" className="rounded-full">
            <Link href="/settings/profile">{t("money.pin_set_link")}</Link>
          </Button>
        )}
      </Card>

      <Button className="w-full rounded-full" size="lg" disabled={!canSubmit} onClick={submit}>
        {pending ? <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden /> : <QrCode className="me-2 h-4 w-4" aria-hidden />}
        {t("money.withdraw_submit")}
      </Button>
      <p className="text-center text-xs text-muted-foreground">{t("money.withdraw_note", { minutes: settings?.pending_expiry_minutes ?? 15 })}</p>
    </>
  );
}
