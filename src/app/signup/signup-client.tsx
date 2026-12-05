"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check, CheckCircle2, Clock, Loader2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import * as z from "zod";

import { authErrorKey } from "@/components/auth/auth-errors";
import { AuthShell } from "@/components/auth/auth-shell";
import { StorePicker } from "@/components/auth/store-picker";
import { StoreAvatar } from "@/components/shell/store-avatar";
import { CreateStoreWizard } from "@/components/stores/create-store-wizard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { clearLocalSession } from "@/lib/offline/session";
import { getNavigationPreference } from "@/context/navigation-context";
import { useTranslation } from "@/hooks/use-translation";
import {
  cancelOnboarding,
  getOnboarding,
  onboardingCreateStore,
  onboardingUpload,
  selectStore,
  submitOnboardingAccount,
  type OnboardingAccountValues,
  type OnboardingResult,
} from "@/lib/blink/auth-actions";
import type { PosOnboardingState, PosStoreDto } from "@/lib/blink/types/core";
import { cn } from "@/lib/utils";

const STEPS = ["account", "store", "review"] as const;

const nameField = (required: boolean) => {
  const base = z.string().trim();
  return required
    ? base.min(1, "required").min(2, "min").max(50, "max")
    : base.refine((v) => v === "" || v.length >= 2, "min").refine((v) => v.length <= 50, "max");
};

const AccountSchema = z.object({
  firstName: nameField(true),
  middleName: nameField(false),
  lastName: nameField(true),
  email: z.string().trim().min(1, "required").email("invalid"),
});
type AccountForm = z.infer<typeof AccountSchema>;

export function SignupClient() {
  const { t } = useTranslation();
  const router = useRouter();
  const loaded = useRef(false);

  const [state, setState] = useState<PosOnboardingState | null>(null);
  const [picker, setPicker] = useState<{ stores: PosStoreDto[]; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const done = useCallback(() => {
    // A fresh sign-in: forget the previous session's cached pages, acting staff and lock flag.
    void clearLocalSession();
    const preferred = getNavigationPreference();
    router.replace(preferred === "launchpad" ? "/home" : "/pos");
    router.refresh();
  }, [router]);

  /** Applies any onboarding outcome; returns the error key when it failed. */
  const handle = useCallback(
    (res: OnboardingResult): string | null => {
      if (!res.ok) {
        const key = authErrorKey(res, "signup");
        if (key === "onboarding_expired") {
          router.replace("/login?error=onboarding_expired");
        }
        return key;
      }
      if (res.status === "signed_in") done();
      else if (res.status === "pick_store") setPicker({ stores: res.stores, token: res.pickToken });
      else setState(res.state);
      return null;
    },
    [done, router]
  );

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    void getOnboarding().then((res) => setError(handle(res)));
  }, [handle]);

  const checkAgain = async () => {
    setBusy(true);
    setError(null);
    const res = await getOnboarding();
    setBusy(false);
    setError(handle(res));
  };

  const signOut = async () => {
    await cancelOnboarding();
    router.replace("/login");
  };

  const submitAccount = async (values?: OnboardingAccountValues) => {
    setBusy(true);
    setError(null);
    const res = await submitOnboardingAccount(values);
    setBusy(false);
    setError(handle(res));
  };

  const pickStore = async (storeId: string) => {
    if (!picker) return;
    setBusy(true);
    setError(null);
    const res = await selectStore(picker.token, storeId);
    if (!res.ok) {
      setBusy(false);
      setError(authErrorKey(res, "store"));
      return;
    }
    done();
  };

  const errorText = error && (
    <p className="text-sm text-destructive" role="alert">
      {t(`login.errors.${error}` as never)}
    </p>
  );

  if (picker) {
    return (
      <AuthShell>
        <Card className="rounded-xl shadow-md">
          <StorePicker stores={picker.stores} busy={busy} error={error} onPick={pickStore} />
        </Card>
      </AuthShell>
    );
  }

  if (!state) {
    return (
      <AuthShell>
        <Card className="rounded-xl shadow-md">
          <CardContent className="flex flex-col items-center justify-center gap-3 p-8 text-sm text-muted-foreground">
            {error ? (
              <>
                {errorText}
                <Button variant="outline" size="sm" onClick={() => void signOut()}>
                  {t("signup.review.signOut")}
                </Button>
              </>
            ) : (
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("signup.loading")}
              </span>
            )}
          </CardContent>
        </Card>
      </AuthShell>
    );
  }

  const stepIndex = STEPS.indexOf(state.step);

  return (
    <AuthShell wide={state.step === "store"}>
      <ol className="mb-6 flex items-center justify-center gap-2" aria-label={t("signup.title")}>
        {STEPS.map((k, i) => (
          <li
            key={k}
            aria-current={i === stepIndex ? "step" : undefined}
            className="flex items-center gap-2"
          >
            <span
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-bold",
                i < stepIndex && "border-success bg-success text-success-foreground",
                i === stepIndex && "border-primary bg-primary text-primary-foreground",
                i > stepIndex && "border-border bg-card text-muted-foreground"
              )}
            >
              {i < stepIndex ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
            </span>
            <span
              className={cn(
                "text-xs font-medium",
                i === stepIndex ? "text-foreground" : "text-muted-foreground"
              )}
            >
              {t(`signup.steps.${k}` as never)}
            </span>
            {i < STEPS.length - 1 && <span className="h-px w-6 bg-border" aria-hidden />}
          </li>
        ))}
      </ol>

      {state.step === "account" && !state.account_exists && (
        <AccountCard
          state={state}
          busy={busy}
          error={error}
          onSubmit={(v) => void submitAccount(v)}
          onSignOut={() => void signOut()}
        />
      )}

      {state.step === "account" && state.account_exists && (
        <Card className="rounded-xl shadow-md">
          <CardHeader>
            <CardTitle className="text-2xl">
              {t("signup.existing.title", { name: displayName(state) })}
            </CardTitle>
            <CardDescription>{t("signup.existing.description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {errorText}
            <Button className="w-full" disabled={busy} onClick={() => void submitAccount()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {t("signup.existing.create")}
            </Button>
            <Button variant="ghost" className="w-full" onClick={() => void signOut()}>
              {t("signup.review.signOut")}
            </Button>
          </CardContent>
        </Card>
      )}

      {state.step === "store" && (
        <>
          <CreateStoreWizard
            embedded
            createStore={onboardingCreateStore}
            uploadFile={onboardingUpload}
            onCreated={() => void checkAgain()}
          />
          <div className="mt-2 flex justify-center">
            <Button variant="ghost" size="sm" onClick={() => void signOut()}>
              {t("signup.review.signOut")}
            </Button>
          </div>
        </>
      )}

      {state.step === "review" && (
        <Card className="rounded-xl shadow-md">
          <CardContent className="flex flex-col items-center gap-5 p-8 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-warning/15 text-warning">
              <Clock className="h-8 w-8" aria-hidden />
            </span>
            <div className="space-y-1">
              <h1 className="text-2xl font-bold">{t("signup.review.title")}</h1>
              <p className="text-sm text-muted-foreground">{t("signup.review.description")}</p>
            </div>
            <ul className="w-full space-y-2">
              {state.stores.map((s) => (
                <li key={s.id} className="flex items-center gap-3 rounded-xl border bg-card p-3 text-start">
                  <StoreAvatar logo={s.logo} name={s.name} className="h-11 w-11" />
                  <span className="min-w-0 flex-1 truncate font-medium" dir="auto">
                    {s.name}
                  </span>
                  {s.status && (
                    <Badge variant="secondary">
                      {t(`login.status.${s.status}` as never, { defaultValue: s.status })}
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
            {errorText}
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
              <Button disabled={busy} onClick={() => void checkAgain()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                {t("signup.review.checkAgain")}
              </Button>
              <Button variant="outline" onClick={() => void signOut()}>
                {t("signup.review.signOut")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </AuthShell>
  );
}

function displayName(state: PosOnboardingState): string {
  const p = state.prefill;
  const name = [p.first_name, p.middle_name, p.last_name].filter(Boolean).join(" ");
  return name || p.email || p.phone || "";
}

function AccountCard({
  state,
  busy,
  error,
  onSubmit,
  onSignOut,
}: {
  state: PosOnboardingState;
  busy: boolean;
  error: string | null;
  onSubmit: (v: OnboardingAccountValues) => void;
  onSignOut: () => void;
}) {
  const { t } = useTranslation();
  const form = useForm<AccountForm>({
    resolver: zodResolver(AccountSchema),
    mode: "onTouched",
    defaultValues: {
      firstName: state.prefill.first_name ?? "",
      middleName: state.prefill.middle_name ?? "",
      lastName: state.prefill.last_name ?? "",
      email: state.prefill.email ?? "",
    },
  });
  const errors = form.formState.errors;
  const msg = (field: string, e?: { message?: string }) =>
    e?.message ? t(`signup.errors.${field}_${e.message}` as never) : null;

  const submit = form.handleSubmit((v) =>
    onSubmit({
      firstName: v.firstName,
      middleName: v.middleName || undefined,
      lastName: v.lastName,
      email: v.email,
    })
  );

  const field = (
    name: "firstName" | "middleName" | "lastName",
    label: string,
    autoComplete: string,
    key: string
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <Input id={name} autoComplete={autoComplete} dir="auto" {...form.register(name)} />
      {errors[name] && (
        <p className="text-xs text-destructive" role="alert">
          {msg(key, errors[name])}
        </p>
      )}
    </div>
  );

  return (
    <Card className="rounded-xl shadow-md">
      <form onSubmit={submit} noValidate>
        <CardHeader>
          <CardTitle className="text-2xl">{t("signup.account.title")}</CardTitle>
          <CardDescription>{t("signup.account.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {field("firstName", t("signup.account.firstName"), "given-name", "first_name")}
          {field("middleName", t("signup.account.middleName"), "additional-name", "middle_name")}
          {field("lastName", t("signup.account.lastName"), "family-name", "last_name")}
          <div className="space-y-1.5">
            <Label htmlFor="email">{t("signup.account.email")}</Label>
            <Input
              id="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              dir="ltr"
              className="rtl:text-start"
              {...form.register("email")}
            />
            {errors.email && (
              <p className="text-xs text-destructive" role="alert">
                {msg("email", errors.email)}
              </p>
            )}
          </div>
          {state.prefill.phone && (
            <div className="space-y-1.5">
              <Label htmlFor="phone">{t("signup.account.phone")}</Label>
              <Input id="phone" value={state.prefill.phone} readOnly disabled dir="ltr" className="rtl:text-start" />
            </div>
          )}
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {t(`login.errors.${error}` as never)}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {t("signup.account.submit")}
          </Button>
          <Button type="button" variant="ghost" className="w-full" onClick={onSignOut}>
            {t("signup.review.signOut")}
          </Button>
        </CardContent>
      </form>
    </Card>
  );
}
