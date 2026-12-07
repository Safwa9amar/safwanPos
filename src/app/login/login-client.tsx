"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { ArrowLeft, ArrowRight, Loader2, ShieldCheck } from "lucide-react";

import { AuthShell } from "@/components/auth/auth-shell";
import { authErrorKey } from "@/components/auth/auth-errors";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import { StorePicker } from "@/components/auth/store-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLanguage } from "@/context/language-context";
import { getNavigationPreference } from "@/context/navigation-context";
import { useTranslation } from "@/hooks/use-translation";
import { selectStore, sendOtp, verifyOtp } from "@/lib/blink/auth-actions";
import { dzPhoneToLocal, isAlgerianMobile } from "@/lib/blink/phone";
import type { PosStoreDto } from "@/lib/blink/types/core";
import { clearLocalSession } from "@/lib/offline/session";
import { shakeEl } from "@/lib/motion-fx";
import { useValueChange } from "@/hooks/use-value-change";

const RESEND_SECONDS = 60;
const OTP_LENGTH = 6;

type Step = "phone" | "otp" | "store";

const errorKey = authErrorKey;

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

  const paramError =
    params.get("error") === "oauth"
      ? "oauth_failed"
      : params.get("error") === "onboarding_expired"
        ? "onboarding_expired"
        : null;
  const handoffFailed = params.get("error") === "handoff" || params.get("error") === "network";

  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [resendIn]);

  const done = useCallback(() => {
    // A fresh sign-in: forget the previous session's cached pages, acting staff and lock flag.
    void clearLocalSession();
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
    if (res.status === "onboarding") {
      router.push("/signup");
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
  const shownError = error ?? (step === "phone" ? paramError : null) ?? (step === "phone" ? phoneError : step === "otp" ? otpError : null);

  // A wrong number / wrong code shakes the field group once (the existing `shake`), whenever a new error message appears.
  const fieldGroup = useRef<HTMLDivElement>(null);
  useValueChange(shownError, (_prev, next) => {
    if (next) shakeEl(fieldGroup.current);
  });

  return (
    <AuthShell>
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
                <div ref={fieldGroup} className="space-y-2">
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
                <OAuthButtons onError={setError} />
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
                <div ref={fieldGroup} className="space-y-2">
                  <Label htmlFor="code">{t("login.otpLabel")}</Label>
                  <Input
                    id="code"
                    dir="ltr"
                    inputMode="numeric"
                    data-numpad="off"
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
            <StorePicker stores={stores} busy={busy} error={shownError} onPick={onPickStore} />
          )}
        </Card>
    </AuthShell>
  );
}
