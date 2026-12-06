"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { CheckCircle2, Clock, CreditCard, Loader2, RefreshCw, Wallet, XCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  getWalletEntries,
  getWalletOverview,
  getWalletTopupStatus,
  quoteWalletTopup,
  startWalletTopup,
  type WalletOverview,
} from "@/app/flexy/wallet/actions";
import { LoadError, PageHeader, useDateFormat } from "@/components/blink-cash/shared";
import { NotSavedYet } from "@/components/offline/saved-data-note";
import { SavedNote as SavedDataNote } from "@/components/services/saved-note";
import { AsOfNote } from "@/components/services/as-of-note";
import { OnlineAction, useServicesOnline } from "@/components/services/online-action";
import { ServicesLoading } from "@/components/services/skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useCurrency } from "@/hooks/use-currency";
import { useSnapshot } from "@/hooks/use-snapshot";
import { useTranslation } from "@/hooks/use-translation";
import { FLEXY_WALLET_KEY, OWNER_ONLY } from "@/lib/offline/services";
import { ensureOk } from "@/lib/offline/snapshots";
import type { FlexyBalance, WalletEntry, WalletMethodId, WalletTopupQuote, WalletTopupStatus } from "@/lib/blink/types/flexy";
import {
  WALLET_MAX,
  WALLET_MIN,
  WALLET_POLL_MAX_MS,
  WALLET_POLL_MS,
  amountInRange,
  entryLabel,
  parseAmount,
  returnedPaymentId,
  safeCheckoutUrl,
  walletErrorKey,
} from "@/lib/flexy-wallet";
import { cn } from "@/lib/utils";

import { Ltr } from "./shared";

/**
 * /flexy/wallet — the owner's Flexy wallet: balance, online top-up (Chargily Pay), ledger.
 * Offline: the saved balance and first page of the ledger can be read (with the "as of" line); adding money, the fee quote, older
 * ledger pages and the return-from-bank check are online only.
 */
export function WalletClient() {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const online = useServicesOnline();
  const paymentId = returnedPaymentId(useSearchParams()?.get("payment"));
  const snap = useSnapshot<WalletOverview>(FLEXY_WALLET_KEY, async () => ensureOk(await getWalletOverview()).data, { minRole: OWNER_ONLY });
  // Pages after the first: fetched on demand (online only), not stored; dropped when the first page is refreshed.
  const [extra, setExtra] = useState<{ base: string | null; items: WalletEntry[]; page: number; total: number } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const data = snap.data;
  const more = extra && extra.base === snap.savedAt ? extra : null;
  const balance: FlexyBalance | null = data?.balance ?? null;
  const entries = [...(data?.entries.items ?? []), ...(more?.items ?? [])];
  const total = more?.total ?? data?.entries.total ?? 0;

  const reload = useCallback(async () => {
    await snap.refresh();
  }, [snap]);

  const loadMore = async () => {
    setLoadingMore(true);
    const page = (more?.page ?? 1) + 1;
    const r = await getWalletEntries(page);
    if (r.ok) setExtra({ base: snap.savedAt, items: [...(more?.items ?? []), ...r.data.items], page, total: r.data.total });
    setLoadingMore(false);
  };

  if (snap.loading) return <div className="mx-auto w-full max-w-3xl p-4 md:p-6"><ServicesLoading /></div>;
  if (!data || !balance) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-6 p-4 md:p-6">
        <PageHeader title={t("flexy.wallet.title")} backHref="/flexy" backLabel={t("flexy.title")} />
        {snap.notSaved ? <NotSavedYet onRetry={() => void snap.refresh()} /> : <LoadError message={snap.error ?? t("flexy.error.generic")} retryLabel={t("flexy.retry")} onRetry={() => void snap.refresh()} />}
      </div>
    );
  }
  const options = data.options;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 p-4 md:p-6">
      <PageHeader title={t("flexy.wallet.title")} backHref="/flexy" backLabel={t("flexy.title")} />

      <SavedDataNote savedAt={snap.savedAt} fromCache={snap.fromCache} />
      {/* Checking a payment made on the bank's page needs the internet; offline there is nothing to ask. */}
      {paymentId && online && <ReturnBanner paymentId={paymentId} onSettled={reload} />}

      <Card className="flex items-center gap-4 p-6">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-primary/10 text-primary">
          <Wallet className="h-7 w-7" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted-foreground">{t("flexy.wallet.balance")}</p>
          <p className="text-3xl font-bold tabular-nums">
            <Ltr>{formatCurrency(balance.available)}</Ltr>
          </p>
          {balance.held > 0 && (
            <p className="text-xs text-muted-foreground">
              {t("flexy.wallet.held")} <Ltr>{formatCurrency(balance.held)}</Ltr>
            </p>
          )}
          {/* The figure above is the saved one: say when it is from, right next to it. */}
          <AsOfNote savedAt={snap.savedAt} fromCache={snap.fromCache} kind="balance" className="mt-2" />
        </div>
        <Button variant="ghost" size="icon" disabled={!online} onClick={() => void reload()} title={t("flexy.refreshBalance")} aria-label={t("flexy.refreshBalance")}>
          <RefreshCw className="h-4 w-4" aria-hidden />
        </Button>
      </Card>
      {balance.frozen && <p className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{t("flexy.error.wallet_frozen")}</p>}

      {options ? (
        <OnlineAction messageKey="services.needs.walletTopup">
          <TopupCard options={options} />
        </OnlineAction>
      ) : <p className="rounded-2xl border bg-muted/40 p-4 text-sm text-muted-foreground">{t("flexy.wallet.error.topup_unavailable")}</p>}
      <p className="text-sm text-muted-foreground">{t("flexy.wallet.supportNote")}</p>

      <Ledger entries={entries} total={total} loadingMore={loadingMore} onMore={() => void loadMore()} />
    </div>
  );
}

// ─── Top up online ───────────────────────────────────────────────────

function TopupCard({ options }: { options: NonNullable<WalletOverview["options"]> }) {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const min = Math.max(options.min, WALLET_MIN);
  const max = Math.min(options.max, WALLET_MAX);
  const [amountText, setAmountText] = useState("");
  const [method, setMethod] = useState<WalletMethodId>(options.methods[0]?.id ?? "edahabia");
  const [quote, setQuote] = useState<WalletTopupQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const amount = parseAmount(amountText);
  const valid = amountInRange(amount, min, max);
  const methodMin = options.methods.find((m) => m.id === method)?.min_amount ?? null;

  // The fee is the server's: ask for it whenever the amount / method settles.
  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    if (!valid) return;
    let cancelled = false;
    setQuoting(true);
    const timer = setTimeout(async () => {
      const r = await quoteWalletTopup(amount, method);
      if (cancelled) return;
      setQuoting(false);
      if (r.ok) setQuote(r.data);
      else setQuoteError(t(walletErrorKey(r.code) as never));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, method, valid]);

  const pay = async () => {
    if (!valid || !quote) return;
    setBusy(true);
    setError(null);
    const r = await startWalletTopup(amount, method, language === "ar" || language === "fr" || language === "en" ? language : undefined);
    const url = r.ok ? safeCheckoutUrl(r.data.checkout_url) : null;
    if (r.ok && url) {
      // Same tab: the gateway sends the owner back to /flexy/wallet?payment=<id>.
      window.location.assign(url);
      return;
    }
    setBusy(false);
    setError(r.ok ? t("flexy.error.generic") : t(walletErrorKey(r.code) as never));
  };

  return (
    <Card className="space-y-5 p-5 md:p-6">
      <div className="flex items-center gap-2">
        <CreditCard className="h-5 w-5 text-primary" aria-hidden />
        <h2 className="text-lg font-bold">{t("flexy.wallet.topup.title")}</h2>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t("flexy.wallet.topup.amount")}>
        {options.quick_amounts
          .filter((q) => q >= min && q <= max)
          .map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => setAmountText(String(q))}
              className={cn(
                "rounded-full border-2 px-4 py-2 text-sm font-bold transition",
                amount === q ? "border-primary bg-primary/10 text-primary" : "border-border bg-card hover:bg-muted"
              )}
            >
              <Ltr>{formatCurrency(q)}</Ltr>
            </button>
          ))}
      </div>

      <div className="space-y-1.5">
        <label htmlFor="wallet-amount" className="text-sm font-medium">
          {t("flexy.wallet.topup.custom", { min: formatCurrency(min), max: formatCurrency(max) })}
        </label>
        <Input
          id="wallet-amount"
          inputMode="numeric"
          dir="ltr"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value.replace(/[^\d\s]/g, ""))}
          placeholder="5000"
          className="h-12 text-lg"
        />
        {amountText && !valid && (
          <p className="text-xs text-destructive">{t("flexy.wallet.topup.range", { min: formatCurrency(min), max: formatCurrency(max) })}</p>
        )}
        {valid && methodMin != null && amount < methodMin && <p className="text-xs text-destructive">{t("flexy.wallet.error.online_min_amount")}</p>}
      </div>

      {options.methods.length > 1 && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{t("flexy.wallet.topup.method")}</p>
          <div className="flex flex-wrap gap-2">
            {options.methods.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={method === m.id}
                onClick={() => setMethod(m.id)}
                className={cn(
                  "rounded-2xl border-2 px-4 py-2.5 text-sm font-semibold transition",
                  method === m.id ? "border-primary bg-primary/10 text-primary" : "border-border bg-card hover:bg-muted"
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {valid && (
        <div className="space-y-1 rounded-2xl bg-muted/50 p-4 text-sm" aria-live="polite">
          {quote ? (
            <>
              <div className="flex items-center justify-between gap-4">
                <span className="font-semibold">{t("flexy.wallet.topup.youPay")}</span>
                <span className="text-base font-bold tabular-nums">
                  <Ltr>{formatCurrency(quote.total)}</Ltr>
                </span>
              </div>
              <p className="text-muted-foreground">
                {t("flexy.wallet.topup.includesFees", { fees: formatCurrency(quote.fees) })} · {t("flexy.wallet.topup.receives", { amount: formatCurrency(quote.amount) })}
              </p>
            </>
          ) : quoteError ? (
            <p className="text-destructive">{quoteError}</p>
          ) : (
            quoting && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label={t("flexy.wallet.loading")} />
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/5 p-3 text-sm font-medium text-destructive">
          {error}
        </p>
      )}

      <Button className="h-14 w-full text-lg" disabled={!valid || !quote || busy} onClick={() => void pay()}>
        {busy && <Loader2 className="me-2 h-5 w-5 animate-spin" aria-hidden />}
        {t("flexy.wallet.topup.pay")}
      </Button>
    </Card>
  );
}

// ─── Back from the gateway ───────────────────────────────────────────

function ReturnBanner({ paymentId, onSettled }: { paymentId: string; onSettled: () => void }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const router = useRouter();
  const [status, setStatus] = useState<WalletTopupStatus | null>(null);
  const [timedOut, setTimedOut] = useState(false);
  const [failed, setFailed] = useState(false);
  const settled = useRef(false);

  useEffect(() => {
    const startedAt = Date.now();
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const r = await getWalletTopupStatus(paymentId);
      if (stop) return;
      if (r.ok) {
        setStatus(r.data);
        setFailed(false);
        if (r.data.status !== "pending") {
          if (!settled.current) {
            settled.current = true;
            onSettled();
          }
          return;
        }
      } else {
        setFailed(true);
      }
      if (Date.now() - startedAt >= WALLET_POLL_MAX_MS) {
        setTimedOut(true);
        return;
      }
      timer = setTimeout(() => void tick(), WALLET_POLL_MS);
    };
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentId]);

  const s = status?.status;
  const paid = s === "paid";
  const bad = s === "failed" || s === "canceled" || s === "expired";
  const tone = paid ? "border-success/30 bg-success/10 text-success" : bad ? "border-destructive/30 bg-destructive/5 text-destructive" : "border-warning/30 bg-warning/10";
  const Icon = paid ? CheckCircle2 : bad ? XCircle : timedOut ? Clock : Loader2;

  return (
    <div role="status" aria-live="polite" className={cn("flex items-start gap-3 rounded-2xl border p-4", tone)}>
      <Icon className={cn("mt-0.5 h-6 w-6 shrink-0", !paid && !bad && !timedOut && "animate-spin")} aria-hidden />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-bold">
          {paid ? t("flexy.wallet.return.paidTitle") : bad ? t("flexy.wallet.return.failedTitle") : timedOut ? t("flexy.wallet.return.slowTitle") : t("flexy.wallet.return.pendingTitle")}
        </p>
        <p className="text-sm opacity-90">
          {paid
            ? t("flexy.wallet.return.paidBody", { amount: formatCurrency(status!.amount) })
            : bad
              ? t("flexy.wallet.return.failedBody")
              : timedOut
                ? t("flexy.wallet.return.slowBody")
                : failed
                  ? t("flexy.wallet.return.checking")
                  : t("flexy.wallet.return.pendingBody")}
        </p>
      </div>
      {(paid || bad || timedOut) && (
        <Button variant="outline" size="sm" onClick={() => router.replace("/flexy/wallet")}>
          {t("flexy.wallet.return.dismiss")}
        </Button>
      )}
    </div>
  );
}

// ─── Ledger ──────────────────────────────────────────────────────────

function Ledger({ entries, total, loadingMore, onMore }: { entries: WalletEntry[]; total: number; loadingMore: boolean; onMore: () => void }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const fmtDate = useDateFormat();

  return (
    <section className="space-y-3" aria-labelledby="wallet-ledger">
      <h2 id="wallet-ledger" className="text-lg font-bold">
        {t("flexy.wallet.ledger.title")}
      </h2>
      {entries.length === 0 ? (
        <p className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">{t("flexy.wallet.ledger.empty")}</p>
      ) : (
        <ul className="divide-y rounded-2xl border bg-card">
          {entries.map((e) => {
            const label = entryLabel(e);
            const credit = e.amount >= 0;
            return (
              <li key={e.id} className="flex items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">
                    {String(t(label.key as never, label.params as never))}
                    {label.phone && (
                      <>
                        {" "}
                        <Ltr>{label.phone}</Ltr>
                      </>
                    )}
                  </p>
                  {label.note && <p className="truncate text-sm text-muted-foreground">{label.note}</p>}
                  <p className="text-xs text-muted-foreground">{fmtDate(e.created_at)}</p>
                </div>
                <div className="text-end">
                  <p className={cn("font-bold tabular-nums", credit ? "text-success" : "text-destructive")}>
                    <Ltr>
                      {credit ? "+" : "−"}
                      {formatCurrency(Math.abs(e.amount))}
                    </Ltr>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("flexy.wallet.ledger.balanceAfter")} <Ltr>{formatCurrency(e.balance_after)}</Ltr>
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {entries.length < total && (
        <OnlineAction messageKey="services.needs.walletMore">
          <Button variant="outline" className="w-full" onClick={onMore} disabled={loadingMore}>
            {loadingMore && <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden />}
            {t("flexy.history.more")}
          </Button>
        </OnlineAction>
      )}
    </section>
  );
}
