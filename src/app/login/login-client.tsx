"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { ArrowLeft, ArrowRight, Loader2, ShieldCheck } from "lucide-react";

import { BlinkWordmark } from "@/components/icons";
import { LanguageSwitcher } from "@/components/shell/language-switcher";
import { StoreAvatar } from "@/components/shell/store-avatar";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/context/language-context";
import { getNavigationPreference } from "@/context/navigation-context";
import { useTranslation } from "@/hooks/use-translation";
import { selectStore, sendOtp, verifyOtp, type ActionError } from "@/lib/blink/auth-actions";
import { dzPhoneToLocal, isAlgerianMobile } from "@/lib/blink/phone";
import type { PosStoreDto } from "@/lib/blink/types/core";

const RESEND_SECONDS = 60;
const OTP_LENGTH = 6;

const KNOWN_ERRORS = [
  "invalid_phone",
  "invalid_otp",
  "not_merchant",
  "no_store",
  "rate_limited",
  "network",
  "store_not_active",
  "pick_expired",
  "session_ended",
  "handoff_invalid",
  "pos_not_configured",
];

type Step = "phone" | "otp" | "store";

/** Server/HTTP failure → one of the `login.errors.*` keys. */
function errorKey(err: ActionError, step: Step): string {
  if (err.code && KNOWN_ERRORS.includes(err.code)) return err.code;
  if (err.status === 429) return "rate_limited";
  if (err.status === 0) return "network";
  if (err.status === 403) return "not_merchant";
  if (step === "otp" && (err.status === 400 || err.status === 401)) return "invalid_otp";
  return "generic";
}

export function LoginClient() {
  const { t } = useTranslation();
  const { dir } = useLanguage();
  const router = useRouter();
  const params = useSearchParams();

  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState("");
  const [stores, setStores] = useState<PosStoreDto[]>([]);
  const [pickToken, setPickToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);

  const phoneSchema = z.object({
    phone: z.string().refine(isAlgerianMobile, { message: "invalid_phone" }),
  });
  const phoneForm = useForm<z.infer<typeof phoneSchema>>({
    resolver: zodResolver(phoneSchema),
    defaultValues: { phone: "" },
  });
  const otpSchema = z.object({
    code: z.string().regex(/^\d{6}$/, { message: "invalid_otp" }),
  });
  const otpForm = useForm<z.infer<typeof otpSchema>>({
    resolver: zodResolver(otpSchema),
    defaultValues: { code: "" },
  });

  const handoffFailed = params.get("error") === "handoff" || params.get("error") === "network";

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  const done = useCallback(() => {
    const preferred = getNavigationPreference();
    router.replace(preferred === "launchpad" ? "/home" : "/pos");
    router.refresh();
  }, [router]);

  const onSendPhone = phoneForm.handleSubmit(async ({ phone: value }) => {
    setBusy(true);
    setError(null);
    const res = await sendOtp(value);
    setBusy(false);
    if (!res.ok) {
      setError(errorKey(res, "phone"));
      return;
    }
    setPhone(value);
    setResendIn(RESEND_SECONDS);
    otpForm.reset({ code: "" });
    setStep("otp");
  });

  const onResend = async () => {
    setBusy(true);
    setError(null);
    const res = await sendOtp(phone);
    setBusy(false);
    if (!res.ok) {
      setError(errorKey(res, "phone"));
      return;
    }
    setResendIn(RESEND_SECONDS);
  };

  const onVerify = otpForm.handleSubmit(async ({ code }) => {
    setBusy(true);
    setError(null);
    const res = await verifyOtp(phone, code);
    if (!res.ok) {
      setBusy(false);
      setError(errorKey(res, "otp"));
      return;
    }
    if (res.status === "pick_store") {
      setBusy(false);
      setStores(res.stores);
      setPickToken(res.pickToken);
      setStep("store");
      return;
    }
    done();
  });

  const onPickStore = async (storeId: string) => {
    setBusy(true);
    setError(null);
    const res = await selectStore(pickToken, storeId);
    if (!res.ok) {
      setBusy(false);
      setError(errorKey(res, "store"));
      if (res.code === "pick_expired") setStep("phone");
      return;
    }
    done();
  };

  const Back = dir === "rtl" ? ArrowRight : ArrowLeft;
  const phoneError = phoneForm.formState.errors.phone ? "invalid_phone" : null;
  const otpError = otpForm.formState.errors.code ? "invalid_otp" : null;
  const shownError = error ?? (step === "phone" ? phoneError : step === "otp" ? otpError : null);

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="absolute end-4 top-4 flex items-center gap-1">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <BlinkWordmark className="h-12 w-auto" />
        </div>

        {handoffFailed && step === "phone" && (
          <p className="mb-4 rounded-xl bg-accent px-4 py-3 text-sm text-foreground" role="alert">
            {t("login.handoffFailed")}
          </p>
        )}

        <Card className="rounded-xl shadow-md">
          {step === "phone" && (
            <form onSubmit={onSendPhone} noValidate>
              <CardHeader>
                <CardTitle className="text-2xl">{t("login.title")}</CardTitle>
                <CardDescription>{t("login.description")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="phone">{t("login.phoneLabel")}</Label>
                  <div className="flex items-center gap-2" dir="ltr">
                    <span className="flex h-10 items-center rounded-md border bg-muted px-3 text-sm text-muted-foreground">
                      +213
                    </span>
                    <Input
                      id="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      autoFocus
                      className="rtl:text-start"
                      placeholder={t("login.phonePlaceholder")}
                      {...phoneForm.register("phone")}
                    />
                  </div>
                </div>
                {shownError && (
                  <p className="text-sm text-destructive" role="alert">
                    {t(`login.errors.${shownError}` as never)}
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {busy ? t("login.sending") : t("login.sendCode")}
                </Button>
                <p className="flex items-start gap-2 text-xs text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                  {t("login.merchantsOnly")}
                </p>
              </CardContent>
            </form>
          )}

          {step === "otp" && (
            <form onSubmit={onVerify} noValidate>
              <CardHeader>
                <CardTitle className="text-2xl">{t("login.otpTitle")}</CardTitle>
                <CardDescription>
                  {t("login.otpDescription", { phone: dzPhoneToLocal(phone) })}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="code">{t("login.otpLabel")}</Label>
                  <Input
                    id="code"
                    dir="ltr"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={OTP_LENGTH}
                    autoFocus
                    placeholder="••••••"
                    className="h-12 text-center text-2xl tracking-[0.5em]"
                    {...otpForm.register("code", {
                      onChange: (e) => {
                        e.target.value = e.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH);
                      },
                    })}
                  />
                </div>
                {shownError && (
                  <p className="text-sm text-destructive" role="alert">
                    {t(`login.errors.${shownError}` as never)}
                  </p>
                )}
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {busy ? t("login.verifying") : t("login.verify")}
                </Button>
                <div className="flex items-center justify-between text-sm">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setStep("phone");
                      setError(null);
                    }}
                  >
                    <Back className="h-4 w-4" />
                    {t("login.changeNumber")}
                  </Button>
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    disabled={busy || resendIn > 0}
                    onClick={onResend}
                  >
                    {resendIn > 0 ? t("login.resendIn", { seconds: resendIn }) : t("login.resend")}
                  </Button>
                </div>
              </CardContent>
            </form>
          )}

          {step === "store" && (
            <>
              <CardHeader>
                <CardTitle className="text-2xl">{t("login.pickStoreTitle")}</CardTitle>
                <CardDescription>{t("login.pickStoreDescription")}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {stores.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={busy || (!!s.status && s.status !== "active")}
                    onClick={() => onPickStore(s.id)}
                    className="flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-start transition-colors hover:border-primary hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <StoreAvatar logo={s.logo} name={s.name} className="h-11 w-11" />
                    <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                    {s.status && (
                      <Badge variant="secondary">
                        {t(`login.status.${s.status}` as never, { defaultValue: s.status })}
                      </Badge>
                    )}
                  </button>
                ))}
                {busy && (
                  <p className="flex items-center gap-2 pt-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t("login.openingStore")}
                  </p>
                )}
                {shownError && (
                  <p className="pt-2 text-sm text-destructive" role="alert">
                    {t(`login.errors.${shownError}` as never)}
                  </p>
                )}
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
