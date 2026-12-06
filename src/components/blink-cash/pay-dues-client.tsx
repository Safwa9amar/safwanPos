"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Banknote, CheckCircle2, Clock, CreditCard, Loader2, Lock } from "lucide-react";

import { payDues, type MoneyResult } from "@/app/blink-cash/actions";
import { NeedsInternet } from "@/components/offline/needs-internet";
import { useSync } from "@/context/sync-context";
import { canUseOnlineOnly } from "@/lib/offline/online-only-controls";
import { ServicesLoading } from "@/components/services/skeleton";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCurrency } from "@/hooks/use-currency";
import { useDues, useManualMethods, useOnlineMethods } from "@/hooks/use-services-data";
import { useTranslation } from "@/hooks/use-translation";
import {
  QUICK_AMOUNTS,
  availableMethods,
  belowMethodMin,
  checkPayAmount,
  defaultPayAmount,
  duesPaymentRef,
  parseAmount,
  sanitizeAmountInput,
  type ApiPaymentMethod,
  type DuesOverview,
  type PayFailure,
  type PayMethodChoice,
} from "@/lib/blink/types/money";
import { currencyLabel, roundMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

import { InfoRow, LoadError, PageHeader, TONE_ICON_BG, useDateFormat, useMethodLabel } from "./shared";

const MANUAL = ["cash_office", "ccp", "baridimob"];

interface Done {
  paymentId: string;
  amount: number;
  storeName: string | null;
  createdAt: string;
  awaitingConfirmation: boolean;
  methodLabel: string;
}

/**
 * Pay dues: nothing but the action (owner PIN, provider checkout), so the whole page needs the internet and nothing is ever queued.
 * Online, the form opens only on a FRESH answer (not a saved copy), so the amount it checks is the current one.
 */
export function PayDuesClient() {
  const { t } = useTranslation();
  const usable = canUseOnlineOnly(useSync().state.connectivity);
  // While a payment is being sent (or its result is on screen) the form stays mounted even if the connection drops: unmounting it
  // would lose the answer of a payment that may well have gone through, and the cashier could pay twice.
  const [sticky, setSticky] = useState(false);
  if (usable || sticky) return <PayDuesLive sticky={sticky} onSticky={setSticky} />;
  return <NeedsInternet title={t("services.pay.offlineTitle")} body={t("services.pay.offlineBody")} />;
}

type Kept = { dues: MoneyResult<DuesOverview>; online: ApiPaymentMethod[]; manual: { id: string; label: string }[] | null };

function PayDuesLive({ sticky, onSticky }: { sticky: boolean; onSticky: (v: boolean) => void }) {
  const { t } = useTranslation();
  const dues = useDues();
  const onlineMethods = useOnlineMethods();
  const manualMethods = useManualMethods();
  const storeId = useSearchParams()?.get("store") ?? null;
  const head = <PageHeader title={t("money.pay_title")} backHref="/blink-cash" backLabel={t("money.back_to_cash")} />;
  // The last FRESH answer the form was built on, kept while a payment is in flight and the connection is gone.
  const [kept, setKept] = useState<Kept | null>(null);
  const fresh = !!dues.data && !dues.fromCache && onlineMethods.data !== null && manualMethods.data !== null;
  if (fresh && dues.data && onlineMethods.data && (kept?.dues.ok !== true || (kept.dues.ok && kept.dues.data !== dues.data))) {
    setKept({ dues: { ok: true, data: dues.data }, online: onlineMethods.data, manual: Array.isArray(manualMethods.data) ? manualMethods.data : null });
  }
  if (sticky && kept) return <PayForm dues={kept.dues} online={kept.online} manual={kept.manual} storeId={storeId} onBusy={onSticky} />;
  const frame = (child: React.ReactNode) => <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">{head}{child}</div>;

  if (dues.error && !dues.data) return frame(<LoadError message={dues.error} retryLabel={t("money.retry")} onRetry={() => void dues.refresh()} />);
  // A saved copy is not enough to pay against: wait for the current answer.
  if (!dues.data || dues.fromCache || onlineMethods.data === null || manualMethods.data === null) {
    if (dues.error) return frame(<LoadError message={dues.error} retryLabel={t("money.retry")} onRetry={() => void dues.refresh()} />);
    return frame(
      <div className="space-y-2 text-center">
        <ServicesLoading />
        <p className="text-sm text-muted-foreground">{t("services.pay.loading")}</p>
      </div>
    );
  }
  const manual = Array.isArray(manualMethods.data) ? manualMethods.data : null;
  return <PayForm dues={{ ok: true, data: dues.data }} online={onlineMethods.data} manual={manual} storeId={storeId} onBusy={onSticky} />;
}

function PayForm({
  dues,
  online,
  manual,
  storeId,
  onBusy,
}: {
  /** Told when a payment is in flight or its result is showing (the page then keeps the form mounted offline). */
  onBusy: (busy: boolean) => void;
  dues: MoneyResult<DuesOverview>;
  online: ApiPaymentMethod[];
  /** Server-configured manual methods; null = the call failed (use the defaults). */
  manual: { id: string; label: string }[] | null;
  storeId: string | null;
}) {
  const { t, language } = useTranslation();
  const { formatCurrency } = useCurrency();
  const router = useRouter();
  const methodLabel = useMethodLabel();
  const dateFmt = useDateFormat();
  const [pending, startTransition] = useTransition();

  const overview = dues.ok ? dues.data : null;
  const store = storeId ? overview?.stores.find((s) => s.storeId === storeId) : undefined;
  // An unknown store id in the URL falls back to "all stores".
  const scopedStoreId = store?.storeId ?? null;
  const outstanding = scopedStoreId ? (store?.duesPayable ?? 0) : (overview?.totalDues ?? 0);

  const [amountStr, setAmountStr] = useState(() => String(defaultPayAmount(outstanding)));
  const [methodKey, setMethodKey] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [failure, setFailure] = useState<PayFailure | null>(null);
  const [done, setDone] = useState<Done | null>(null);

  const busy = pending || done !== null;
  useEffect(() => {
    onBusy(busy);
  }, [busy, onBusy]);

  const amount = parseAmount(amountStr);
  const check = checkPayAmount(amount, outstanding);

  const methods = availableMethods(
    online,
    manual ?? MANUAL.map((id) => ({ id, label: methodLabel(id) })),
    (m) => methodLabel(m.id, m.label)
  );
  const all: PayMethodChoice[] = [...methods.online, ...methods.manual];
  const selected = all.find((m) => `${m.kind}:${m.id}` === methodKey) ?? null;
  const selectedBelowMin =
    selected?.kind === "online" && belowMethodMin(selected.method, amount);

  if (!dues.ok) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
        <PageHeader
          title={t("money.pay_title")}
          backHref="/blink-cash"
          backLabel={t("money.back_to_cash")}
        />
        <LoadError message={dues.error} retryLabel={t("money.retry")} onRetry={() => router.refresh()} />
      </div>
    );
  }

  if (done) {
    const pendingNote = done.awaitingConfirmation;
    return (
      <div className="mx-auto w-full max-w-xl space-y-6 p-4 md:p-6">
        <div className="flex flex-col items-center gap-3 pt-6 text-center">
          <span
            className={cn(
              "flex h-20 w-20 items-center justify-center rounded-full",
              pendingNote ? TONE_ICON_BG.warning : TONE_ICON_BG.success
            )}
          >
            {pendingNote ? <Clock className="h-9 w-9" aria-hidden /> : <CheckCircle2 className="h-9 w-9" aria-hidden />}
          </span>
          <h1 className="text-2xl font-bold">
            {t(pendingNote ? "money.summary_pending_title" : "money.summary_success_title")}
          </h1>
          <p className="max-w-md text-sm text-muted-foreground">
            {t(pendingNote ? "money.summary_pending_subtitle" : "money.summary_success_subtitle")}
          </p>
          {pendingNote && (
            <span className="rounded-full bg-warning/20 px-3 py-1 text-xs font-bold text-warning-foreground dark:text-warning">
              {t("money.summary_pending_badge")}
            </span>
          )}
        </div>
        <Card className="space-y-1 p-5">
          <InfoRow label={t(pendingNote ? "money.summary_request_date" : "money.summary_date")}>
            {dateFmt(done.createdAt)}
          </InfoRow>
          {done.storeName && <InfoRow label={t("money.summary_store")}>{done.storeName}</InfoRow>}
          <InfoRow label={t("money.summary_transaction_id")}>{duesPaymentRef(done.paymentId)}</InfoRow>
          <InfoRow label={t("money.summary_method")}>{done.methodLabel}</InfoRow>
          <InfoRow label={t(pendingNote ? "money.summary_amount_requested" : "money.summary_amount_paid")} strong>
            {formatCurrency(done.amount)}
          </InfoRow>
        </Card>
        <Button asChild className="w-full rounded-full" size="lg">
          <Link href="/blink-cash">{t("money.summary_done")}</Link>
        </Button>
      </div>
    );
  }

  const issueText = (() => {
    if (!check.issue || check.issue === "empty") return null;
    if (check.issue === "below_min")
      return t("money.pay_min_payment", {
        amount: roundMoney(check.minAmount),
        currency: currencyLabel(language),
      });
    if (check.issue === "above_max") return t("money.pay_amount_max");
    return t("money.pay_overpayment_blocked");
  })();

  const pinValid = /^\d{4,6}$/.test(pin);
  const canSubmit = check.ok && !!selected && !selectedBelowMin && pinValid && !pending;

  const failureText = (() => {
    if (!failure) return null;
    switch (failure.reason) {
      case "invalid_pin":
        return t("money.pin_wrong");
      case "pin_locked":
        return t("money.pin_locked", { minutes: failure.minutes ?? 1 });
      case "exceeds":
        return t("money.pay_error_exceeds");
      case "method_unavailable":
        return t("money.method_unavailable");
      case "pin_not_set_up":
        return t("money.pin_not_set");
      default:
        return failure.message ?? t("money.load_error");
    }
  })();

  const submit = () => {
    if (!selected || !canSubmit) return;
    setFailure(null);
    startTransition(async () => {
      const res = await payDues({
        amount,
        method: selected.id,
        pin,
        storeId: scopedStoreId,
        locale: language === "ar" || language === "fr" ? language : "en",
      });
      if (!res.ok) {
        setPin("");
        setFailure(res);
        return;
      }
      if (res.kind === "online") {
        // The status page opens the checkout (a user gesture there avoids popup blockers)
        // and polls the payment until the gateway settles it.
        router.push(`/blink-cash/payments/${encodeURIComponent(res.paymentId)}?open=1`);
        return;
      }
      setDone({
        paymentId: res.paymentId,
        amount: res.amount,
        storeName: res.storeName,
        createdAt: res.createdAt,
        awaitingConfirmation: res.awaitingConfirmation,
        methodLabel: selected.label,
      });
    });
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 p-4 md:p-6">
      <PageHeader
        title={t("money.pay_title")}
        subtitle={
          store ? t("money.pay_for_store", { store: store.storeName }) : t("money.pay_for_all")
        }
        backHref="/blink-cash"
        backLabel={t("money.back_to_cash")}
      />

      {/* Amount */}
      <Card className="space-y-4 p-5">
        <Label htmlFor="pay-amount">{t("money.pay_enter_amount")}</Label>
        <div className="flex items-baseline gap-2">
          <Input
            id="pay-amount"
            inputMode="decimal"
            value={amountStr}
            onChange={(e) => setAmountStr(sanitizeAmountInput(e.target.value))}
            maxLength={10}
            placeholder="0"
            dir="ltr"
            className="h-14 min-w-0 text-2xl font-bold tabular-nums sm:text-3xl"
          />
          <span className="text-xl font-semibold text-muted-foreground">{currencyLabel(language)}</span>
        </div>
        <p className="text-sm text-muted-foreground">
          {t("money.pay_current_dues")} <b className="tabular-nums">{formatCurrency(outstanding)}</b>
        </p>
        {issueText && <p className="text-sm text-destructive">{issueText}</p>}
        {check.issue === "exceeds_dues" && outstanding > 0 && (
          <Button
            type="button"
            variant="outline"
            className="rounded-full"
            onClick={() => setAmountStr(String(roundMoney(outstanding)))}
          >
            {t("money.pay_full_amount")}
          </Button>
        )}
        <div className="space-y-2">
          <p className="text-xs font-bold tracking-wide text-muted-foreground">{t("money.pay_quick_add")}</p>
          <div className="flex flex-wrap gap-2">
            {QUICK_AMOUNTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setAmountStr(String(roundMoney(parseAmount(amountStr) + q)))}
                className="rounded-full border bg-card px-4 py-2 text-sm font-semibold hover:bg-muted"
              >
                +{q.toLocaleString(language === "ar" ? "ar-DZ" : language === "fr" ? "fr-FR" : "en-US")}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {/* Method */}
      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-bold">{t("money.pay_method_title")}</h2>
          <p className="text-sm text-muted-foreground">{t("money.pay_method_subtitle")}</p>
        </div>
        {all.length === 0 && (
          <p className="py-4 text-sm text-muted-foreground">{t("money.pay_no_methods")}</p>
        )}
        {methods.online.length > 0 && (
          <MethodGroup
            heading={methods.manual.length > 0 ? t("money.pay_status_section_online") : undefined}
            choices={methods.online}
            selectedKey={methodKey}
            onSelect={setMethodKey}
            amount={amount}
          />
        )}
        {methods.manual.length > 0 && (
          <MethodGroup
            heading={methods.online.length > 0 ? t("money.pay_status_section_manual") : undefined}
            choices={methods.manual}
            selectedKey={methodKey}
            onSelect={setMethodKey}
            amount={amount}
          />
        )}
        {selected && (
          <p className="text-xs text-muted-foreground">
            {t(selected.kind === "online" ? "money.pay_online_note" : "money.pay_manual_note")}
          </p>
        )}
      </section>

      {/* PIN */}
      <Card className="space-y-3 p-5">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-primary" aria-hidden />
          <Label htmlFor="pay-pin">{t("money.pin_label")}</Label>
        </div>
        <p className="text-sm text-muted-foreground">{t("money.pin_hint")}</p>
        <Input
          id="pay-pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          value={pin}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, "").slice(0, 6));
            setFailure(null);
          }}
          dir="ltr"
          maxLength={6}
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
        {failure?.reason === "pin_not_set_up" && (
          <Button asChild variant="outline" className="rounded-full">
            <Link href="/settings/profile">{t("money.pin_set_link")}</Link>
          </Button>
        )}
      </Card>

      <Button className="w-full rounded-full" size="lg" disabled={!canSubmit} onClick={submit}>
        {pending ? (
          <>
            <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden />
            {t("money.pay_paying")}
          </>
        ) : (
          <>
            {selected?.kind === "manual" ? (
              <Banknote className="me-2 h-4 w-4" aria-hidden />
            ) : (
              <CreditCard className="me-2 h-4 w-4" aria-hidden />
            )}
            {t("money.pay_confirm")}
            {amount > 0 ? ` · ${formatCurrency(amount)}` : ""}
          </>
        )}
      </Button>
    </div>
  );
}

function MethodGroup({
  heading,
  choices,
  selectedKey,
  onSelect,
  amount,
}: {
  heading?: string;
  choices: PayMethodChoice[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  amount: number;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  return (
    <div className="space-y-2">
      {heading && <p className="text-xs font-bold tracking-wide text-muted-foreground">{heading}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {choices.map((c) => {
          const key = `${c.kind}:${c.id}`;
          const belowMin = c.kind === "online" && belowMethodMin(c.method, amount);
          const note =
            c.kind === "online"
              ? belowMin
                ? t("money.pay_status_min_amount", { amount: formatCurrency(c.method.min_amount ?? 0) })
                : c.method.dzd_rate
                  ? t("money.pay_status_charged_in_eur", { rate: formatCurrency(c.method.dzd_rate) })
                  : null
              : null;
          const active = key === selectedKey;
          return (
            <button
              key={key}
              type="button"
              disabled={belowMin}
              onClick={() => onSelect(key)}
              aria-pressed={active}
              className={cn(
                "flex items-center gap-3 rounded-2xl border bg-card p-4 text-start transition-colors",
                active ? "border-primary ring-2 ring-primary/30" : "hover:bg-muted/60",
                belowMin && "opacity-55"
              )}
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                {c.kind === "online" ? (
                  <CreditCard className="h-5 w-5" aria-hidden />
                ) : (
                  <Banknote className="h-5 w-5" aria-hidden />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{c.label}</span>
                {note && (
                  <span className={cn("block text-xs", belowMin ? "text-destructive" : "text-muted-foreground")}>
                    {note}
                  </span>
                )}
              </span>
              {c.kind === "online" && c.method.test_mode && (
                <span className="rounded-full bg-warning/20 px-2 py-0.5 text-[11px] font-bold text-warning-foreground dark:text-warning">
                  {t("money.pay_status_test_mode")}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
