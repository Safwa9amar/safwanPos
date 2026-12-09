"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { changePin, getPinState, sendPinResetCode, setupPin, verifyPinResetCode } from "@/app/settings/profile/actions";
import type { Failure } from "@/app/account/owner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { PIN_LENGTH, checkNewPin, checkPinChange, sanitizePin } from "@/lib/blink/types/account";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const Values = z.object({ current: z.string(), pin: z.string(), confirm: z.string() });
type PinValues = z.infer<typeof Values>;
const EMPTY: PinValues = { current: "", pin: "", confirm: "" };

function PinField({
  form,
  name,
  label,
  autoComplete,
}: {
  form: ReturnType<typeof useForm<PinValues>>;
  name: keyof PinValues;
  label: string;
  autoComplete: string;
}) {
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <FormControl>
            <Input
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={PIN_LENGTH}
              autoComplete={autoComplete}
              dir="ltr"
              className="text-center tracking-[0.5em]"
              {...field}
              onChange={(e) => field.onChange(sanitizePin(e.target.value))}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
}

/** Minutes to show for a lock / rate limit (`retryAfter` is in seconds). */
const minutesOf = (retryAfter: number | undefined) => Math.max(1, Math.ceil((retryAfter ?? 60) / 60));

type ForgotStep = "send" | "code" | "pin";
const ForgotValues = z.object({ otp: z.string(), pin: z.string(), confirm: z.string() });
type ForgotFormValues = z.infer<typeof ForgotValues>;
const RESEND_SECONDS = 60;

/** The message of a failed forgot-PIN call: every code the server sends has its own translated text, never the raw server text. */
function forgotErrorText(tx: Tx, res: Failure, step: ForgotStep): string {
  switch (res.code) {
    case "pin_reset_rate_limited":
      return tx("account.pin.forgot_err_rate", { minutes: minutesOf(res.retryAfter) });
    case "pin_reset_locked":
      return tx("account.pin.forgot_err_locked", { minutes: minutesOf(res.retryAfter) });
    case "phone_unverified":
      return tx("account.pin.forgot_err_unverified");
    case "pin_reset_required":
      return tx("account.pin.forgot_err_expired");
    case "network":
      return tx("account.pin.forgot_err_network");
  }
  // Codeless 400s of the reset endpoints, told apart (never "wrong code" for a missing / unverified phone).
  if (res.reason === "no_phone") return tx("account.pin.forgot_err_no_phone");
  if (res.reason === "phone_unverified") return tx("account.pin.forgot_err_unverified");
  if (res.status === 0 || res.status === 503 || res.status === 504) return tx("account.pin.forgot_err_network");
  if (res.status === 400 || res.status === 401) return tx(step === "send" ? "account.pin.forgot_err_no_phone" : "account.pin.forgot_err_code");
  return tx("account.pin.err_generic");
}

/** Forgot PIN: SMS code to the number on the account, then the new PIN (the server allows it for 10 minutes after the code). */
function ForgotPinFlow({ reason, onCancel, onDone }: { reason: boolean; onCancel: () => void; onDone: () => void }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [step, setStep] = useState<ForgotStep>("send");
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const form = useForm<ForgotFormValues>({ resolver: zodResolver(ForgotValues), defaultValues: { otp: "", pin: "", confirm: "" } });
  const { isSubmitting } = form.formState;

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  const send = async () => {
    setError(null);
    const res = await sendPinResetCode();
    if ("error" in res) {
      setError(forgotErrorText(tx, res, "send"));
      if (res.code === "pin_reset_rate_limited" && res.retryAfter) setCooldown(Math.min(res.retryAfter, 3600));
      return;
    }
    form.reset({ otp: "", pin: "", confirm: "" });
    setCooldown(RESEND_SECONDS);
    setStep("code");
  };

  const verify = async (v: ForgotFormValues) => {
    setError(null);
    if (!/^\d{6}$/.test(v.otp)) {
      setError(tx("account.pin.forgot_err_code_len"));
      return;
    }
    const res = await verifyPinResetCode(v.otp);
    if ("error" in res) {
      setError(forgotErrorText(tx, res, "code"));
      return;
    }
    setStep("pin");
  };

  const save = async (v: ForgotFormValues) => {
    setError(null);
    const issue = checkNewPin(v.pin, v.confirm);
    if (issue) {
      setError(tx(issue === "length" ? "account.pin.err_length" : "account.pin.err_mismatch"));
      return;
    }
    const res = await setupPin(v.pin);
    if ("error" in res) {
      setError(forgotErrorText(tx, res, "pin"));
      // The verified window is gone: start again from a new code.
      if (res.code === "pin_reset_required") {
        form.reset({ otp: "", pin: "", confirm: "" });
        setStep("send");
      }
      return;
    }
    toast({ title: tx("account.pin.forgot_done") });
    onDone();
  };

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(step === "code" ? verify : step === "pin" ? save : () => send())}
        className="grid max-w-sm gap-4"
      >
        {reason && step === "send" && <p className="text-sm font-medium">{tx("account.pin.forgot_reset_required")}</p>}
        {step === "send" && <p className="text-sm text-muted-foreground">{tx("account.pin.forgot_intro")}</p>}
        {step === "code" && (
          <>
            <p className="text-sm text-muted-foreground">{tx("account.pin.forgot_code_sent")}</p>
            <FormField
              control={form.control}
              name="otp"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{tx("account.pin.forgot_code_label")}</FormLabel>
                  <FormControl>
                    <Input
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      autoComplete="one-time-code"
                      dir="ltr"
                      className="text-center tracking-[0.5em]"
                      {...field}
                      onChange={(e) => field.onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        )}
        {step === "pin" && (
          <>
            <p className="text-sm text-muted-foreground">{tx("account.pin.forgot_new_intro")}</p>
            <PinField form={form as unknown as ReturnType<typeof useForm<PinValues>>} name="pin" label={tx("account.pin.new")} autoComplete="new-password" />
            <PinField form={form as unknown as ReturnType<typeof useForm<PinValues>>} name="confirm" label={tx("account.pin.confirm")} autoComplete="new-password" />
          </>
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" />}
            {tx(step === "send" ? "account.pin.forgot_send" : step === "code" ? "account.pin.forgot_verify" : "account.pin.forgot_save")}
          </Button>
          {step === "code" && (
            <Button type="button" variant="outline" disabled={isSubmitting || cooldown > 0} onClick={() => void send()}>
              {cooldown > 0 ? tx("account.pin.forgot_resend_in", { seconds: cooldown }) : tx("account.pin.forgot_resend")}
            </Button>
          )}
          <button type="button" className="text-xs text-primary hover:underline" onClick={onCancel}>
            {tx("account.pin.forgot_cancel")}
          </button>
        </div>
      </form>
    </Form>
  );
}

/**
 * The owner's Blink Cash PIN: create it, or change it (current PIN + a new one, typed twice).
 * Same rules as the app: exactly 4 digits; the server counts wrong current PINs toward a lockout.
 */
export function PinCard() {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  // null = still asking the server whether a PIN exists.
  const [hasPin, setHasPin] = useState<boolean | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // Forgot-PIN flow; `forgotReason` = we got here because the server said a phone check is required.
  const [forgot, setForgot] = useState(false);
  const [forgotReason, setForgotReason] = useState(false);
  const wantsForgot = useSearchParams()?.get("forgotPin") === "1";
  const form = useForm<PinValues>({ resolver: zodResolver(Values), defaultValues: EMPTY });
  const { isSubmitting } = form.formState;

  useEffect(() => {
    let live = true;
    void getPinState().then((s) => {
      // Couldn't tell: offer "change" (it answers "PIN not set up" if there is none) alongside the switch below.
      if (live) {
        setHasPin(s ? s.hasPin : true);
        // The pay form links here ("?forgotPin=1") from its wrong-PIN / locked states.
        if (wantsForgot && s?.hasPin !== false) setForgot(true);
      }
    });
    return () => {
      live = false;
    };
  }, [wantsForgot]);

  const issueText = (issue: "length" | "mismatch" | "same_as_current") =>
    tx(issue === "length" ? "account.pin.err_length" : issue === "mismatch" ? "account.pin.err_mismatch" : "account.pin.err_same");

  const onSubmit = async (v: PinValues) => {
    setFormError(null);
    const creating = hasPin === false;
    const issue = creating ? checkNewPin(v.pin, v.confirm) : checkPinChange(v.current, v.pin, v.confirm);
    if (issue) {
      setFormError(issueText(issue));
      return;
    }
    const res = creating ? await setupPin(v.pin) : await changePin(v.current, v.pin);
    if ("error" in res) {
      if (res.code === "pin_reset_required") {
        // Not a wrong PIN: the server wants the phone checked first.
        form.reset(EMPTY);
        setForgotReason(true);
        setForgot(true);
      } else if (res.retryAfter != null || res.code === "pin_locked") {
        const minutes = Math.max(1, Math.ceil((res.retryAfter ?? 60) / 60));
        setFormError(tx("account.pin.err_locked", { minutes }));
      } else if (res.status === 403 && res.attemptsLeft != null) {
        setFormError(tx("account.pin.err_wrong", { count: res.attemptsLeft }));
      } else if (res.status === 403) {
        setFormError(tx("account.pin.err_wrong_plain"));
      } else if (res.status === 400 && res.reason === "pin_not_set_up") {
        // The server has no PIN yet: switch to creating one.
        setHasPin(false);
        form.reset(EMPTY);
        setFormError(tx("account.pin.err_not_set"));
      } else {
        setFormError(tx("account.pin.err_generic"));
      }
      return;
    }
    form.reset(EMPTY);
    setHasPin(true);
    toast({ title: tx(creating ? "account.pin.created" : "account.pin.changed") });
  };

  const creating = hasPin === false;

  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="h-4 w-4 text-primary" aria-hidden />
          {tx(forgot ? "account.pin.forgot_title" : creating ? "account.pin.create_title" : "account.pin.change_title")}
        </CardTitle>
        <CardDescription>{tx("account.pin.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {hasPin !== null && forgot ? (
          <ForgotPinFlow
            reason={forgotReason}
            onCancel={() => {
              setForgot(false);
              setForgotReason(false);
            }}
            onDone={() => {
              setForgot(false);
              setForgotReason(false);
              setHasPin(true);
            }}
          />
        ) : hasPin === null ? (
          <div className="flex justify-center py-4">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label={tx("account.pin.loading")} />
          </div>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="grid max-w-sm gap-4">
              {!creating && <PinField form={form} name="current" label={tx("account.pin.current")} autoComplete="current-password" />}
              <PinField form={form} name="pin" label={tx(creating ? "account.pin.new_create" : "account.pin.new")} autoComplete="new-password" />
              <PinField form={form} name="confirm" label={tx("account.pin.confirm")} autoComplete="new-password" />
              {formError && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {formError}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting && <Loader2 className="animate-spin" />}
                  {tx(creating ? "account.pin.create_submit" : "account.pin.change_submit")}
                </Button>
                <button
                  type="button"
                  className="text-xs text-primary hover:underline"
                  onClick={() => {
                    form.reset(EMPTY);
                    setFormError(null);
                    setHasPin(!creating ? false : true);
                  }}
                >
                  {tx(creating ? "account.pin.have_pin" : "account.pin.no_pin_yet")}
                </button>
                {!creating && (
                  <button
                    type="button"
                    className="text-xs text-primary hover:underline"
                    onClick={() => {
                      form.reset(EMPTY);
                      setFormError(null);
                      setForgot(true);
                    }}
                  >
                    {tx("account.pin.forgot_link")}
                  </button>
                )}
              </div>
            </form>
          </Form>
        )}
      </CardContent>
    </Card>
  );
}
