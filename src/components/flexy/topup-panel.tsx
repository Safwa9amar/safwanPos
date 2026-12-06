"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Send } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";

import { sendTopup } from "@/app/flexy/actions";
import { OnlineAction } from "@/components/services/online-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import type { FlexyBalance, FlexyCatalog, FlexyOperator, FlexyOrder } from "@/lib/blink/types/flexy";
import {
  detectOperator,
  formatLocalNumber,
  merchantPrice,
  newIdempotencyKey,
  nationalDigits,
  numberMatchesOperator,
  operatorTheme,
  priceSummary,
  topupSchema,
} from "@/lib/flexy";
import { cn } from "@/lib/utils";

import { ErrorNote, Ltr } from "./shared";

type Values = { phone: string; value: number };

function OperatorTile({ op, active, onPick }: { op: FlexyOperator; active: boolean; onPick: () => void }) {
  const theme = operatorTheme(op.key);
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={active}
      className={cn(
        "flex min-h-24 flex-1 flex-col items-center justify-center gap-2 rounded-2xl border-2 p-3 text-base font-bold transition",
        theme.tile,
        active ? "ring-4 ring-primary/40" : "opacity-80 hover:opacity-100"
      )}
    >
      {op.logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote operator logos from the Chargily catalog
        <img src={op.logo} alt="" className="h-10 w-auto max-w-24 object-contain" />
      ) : (
        <span className={cn("grid h-10 w-10 place-items-center rounded-full text-lg", theme.chip)} aria-hidden>
          {op.name.slice(0, 1)}
        </span>
      )}
      {op.name}
    </button>
  );
}

/** Flexy: operator, number (operator auto-detected), amount or bundle, summary, explicit confirm, send. */
export function TopupPanel({
  catalog,
  balance,
  onSent,
}: {
  catalog: FlexyCatalog;
  balance: FlexyBalance;
  onSent: (order: FlexyOrder, balance: FlexyBalance) => void;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { min, max, quick_amounts, commission_pct } = catalog.topup;
  const [operatorKey, setOperatorKey] = useState<string | null>(null);
  const [modeId, setModeId] = useState<number | null>(null);
  const [step, setStep] = useState<"form" | "confirm">("form");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code?: string; message?: string } | null>(null);
  // One key per attempt: a double-tap or a retry after a network error never charges twice.
  const attempt = useRef(newIdempotencyKey());

  const form = useForm<Values>({
    resolver: zodResolver(topupSchema(min, max)),
    mode: "onChange",
    defaultValues: { phone: "", value: undefined as unknown as number },
  });
  const phone = form.watch("phone");
  const value = form.watch("value");

  const detected = useMemo(() => detectOperator(phone, catalog.operators), [phone, catalog.operators]);
  const op = catalog.operators.find((o) => o.key === (operatorKey ?? detected)) ?? null;
  const mode = op?.modes.find((m) => m.id === modeId) ?? null;
  const face = mode ? mode.face_value : Number(value) || 0;
  const price = mode ? mode.price : merchantPrice(face, commission_pct);
  const summary = priceSummary(face, price);
  const numberOk = !!op && numberMatchesOperator(phone, op);
  const amountOk = mode ? true : Number.isInteger(face) && face >= min && face <= max;
  const enough = balance.available >= price;
  const ready = numberOk && amountOk && face > 0;

  const send = async () => {
    if (!op || busy) return;
    setBusy(true);
    setError(null);
    const r = await sendTopup({
      operator: op.key,
      phone: nationalDigits(phone),
      ...(mode ? { mode_id: mode.id } : { value: face }),
      idempotency_key: attempt.current,
    });
    setBusy(false);
    if (!r.ok) {
      setError({ code: r.code, message: r.error });
      setStep("form");
      // A refusal means nothing was charged; a fresh attempt gets a fresh key.
      if (r.code) attempt.current = newIdempotencyKey();
      return;
    }
    attempt.current = newIdempotencyKey();
    onSent(r.data.order, r.data.balance);
  };

  if (step === "confirm" && op) {
    return (
      <Card className="mx-auto w-full max-w-xl space-y-5 p-6">
        <h2 className="text-xl font-bold">{t("flexy.confirm.title")}</h2>
        <div className="space-y-3 rounded-2xl bg-muted/50 p-5 text-center">
          <p className="text-sm text-muted-foreground">{t("flexy.confirm.sendTo")}</p>
          <Ltr className="block text-4xl font-extrabold tracking-wide tabular-nums">{formatLocalNumber(phone)}</Ltr>
          <p className="text-lg font-semibold uppercase">{op.name}</p>
          <Ltr className="block text-3xl font-extrabold text-primary tabular-nums">{formatCurrency(face)}</Ltr>
        </div>
        {error && <ErrorNote code={error.code} message={error.message} />}
        <div className="flex gap-3">
          <Button variant="outline" className="h-14 flex-1" onClick={() => setStep("form")} disabled={busy}>
            {t("flexy.confirm.edit")}
          </Button>
          {/* Paid live to the telecom provider: never queued, so offline the button is replaced by the reason. */}
          <OnlineAction messageKey="services.needs.topup">
            <Button className="h-14 flex-[2] text-lg" onClick={() => void send()} disabled={busy}>
              {busy ? <Loader2 className="me-2 h-5 w-5 animate-spin" aria-hidden /> : <Send className="me-2 h-5 w-5 rtl:-scale-x-100" aria-hidden />}
              {t("flexy.confirm.send")}
            </Button>
          </OnlineAction>
        </div>
      </Card>
    );
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-5">
        <div className="flex gap-3" role="group" aria-label={t("flexy.operator")}>
          {catalog.operators.map((o) => (
            <OperatorTile
              key={o.key}
              op={o}
              active={op?.key === o.key}
              onPick={() => {
                setOperatorKey(o.key);
                setModeId(null);
              }}
            />
          ))}
        </div>

        <Card className="space-y-2 p-5">
          <label htmlFor="flexy-phone" className="text-sm font-medium text-muted-foreground">
            {t("flexy.number")}
          </label>
          <Input
            id="flexy-phone"
            inputMode="tel"
            autoComplete="off"
            dir="ltr"
            placeholder="0X XX XX XX XX"
            className="h-16 text-start text-3xl font-bold tracking-wider tabular-nums"
            value={formatLocalNumber(phone)}
            onChange={(e) => {
              form.setValue("phone", e.target.value, { shouldValidate: true });
              setOperatorKey(null); // follow the detected operator while typing
            }}
          />
          {phone && op && !numberOk && nationalDigits(phone).length >= 9 && (
            <p className="text-sm text-destructive">{t("flexy.error.operator_mismatch")}</p>
          )}
          {phone && !op && nationalDigits(phone).length >= 2 && <p className="text-sm text-destructive">{t("flexy.error.invalid_number")}</p>}
        </Card>

        <Card className="space-y-3 p-5">
          <p className="text-sm font-medium text-muted-foreground">{t("flexy.amount")}</p>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
            {quick_amounts.map((a) => (
              <Button
                key={a}
                type="button"
                variant={!mode && Number(value) === a ? "default" : "outline"}
                className="h-14 text-lg font-bold tabular-nums"
                onClick={() => {
                  setModeId(null);
                  form.setValue("value", a, { shouldValidate: true });
                }}
              >
                {a}
              </Button>
            ))}
          </div>
          <Input
            type="number"
            inputMode="numeric"
            dir="ltr"
            min={min}
            max={max}
            placeholder={t("flexy.customAmount", { min, max })}
            className="h-14 text-start text-xl font-bold tabular-nums"
            value={mode || !value ? "" : value}
            onChange={(e) => {
              setModeId(null);
              form.setValue("value", e.target.value === "" ? (undefined as unknown as number) : Number(e.target.value), { shouldValidate: true });
            }}
          />
          {!mode && value !== undefined && !amountOk && (
            <p className="text-sm text-destructive">{t("flexy.error.invalid_amount")}</p>
          )}
        </Card>

        {op && op.modes.length > 0 && (
          <Card className="space-y-3 p-5">
            <p className="text-sm font-medium text-muted-foreground">{t("flexy.offers")}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {op.modes.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setModeId(m.id === modeId ? null : m.id)}
                  aria-pressed={m.id === modeId}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-xl border p-3 text-start",
                    m.id === modeId ? "border-primary bg-primary/10" : "hover:bg-muted"
                  )}
                >
                  <span className="font-semibold">{m.name}</span>
                  <Ltr className="font-bold tabular-nums">{formatCurrency(m.face_value)}</Ltr>
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>

      <Card className="h-fit space-y-4 p-5 lg:sticky lg:top-4">
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{t("flexy.summary.customerPays")}</dt>
            <dd><Ltr className="text-lg font-bold tabular-nums">{formatCurrency(summary.customerPays)}</Ltr></dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{t("flexy.summary.youPay")}</dt>
            <dd><Ltr className="font-semibold tabular-nums">{formatCurrency(summary.youPay)}</Ltr></dd>
          </div>
          <div className="flex justify-between gap-3 border-t pt-2">
            <dt className="text-muted-foreground">{t("flexy.summary.profit")}</dt>
            <dd><Ltr className="font-bold text-success tabular-nums">{formatCurrency(summary.profit)}</Ltr></dd>
          </div>
        </dl>
        {ready && !enough && <ErrorNote code="insufficient_balance" />}
        {error && step === "form" && <ErrorNote code={error.code} message={error.message} />}
        <Button className="h-16 w-full text-xl" disabled={!ready || !enough || balance.frozen} onClick={() => setStep("confirm")}>
          <Send className="me-2 h-5 w-5 rtl:-scale-x-100" aria-hidden />
          {t("flexy.send")}
        </Button>
      </Card>
    </div>
  );
}
