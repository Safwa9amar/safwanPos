"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { KeyRound, Loader2, WifiOff } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { setOwnerTillPin } from "@/lib/blink/auth-actions";
import { canUseOnlineOnly } from "@/lib/offline/online-only-controls";

const PIN = /^\d{4,6}$/;
const Schema = z
  .object({
    pin: z.string(),
    repeat: z.string(),
    accountPin: z.string().min(1, "account_required"),
  })
  .superRefine((v, ctx) => {
    // Empty new PIN is allowed only for "Remove" (validated by the handler); when typed it must be valid.
    if (v.pin && !PIN.test(v.pin)) ctx.addIssue({ code: "custom", path: ["pin"], message: "pin_invalid" });
    else if (v.pin !== v.repeat) ctx.addIssue({ code: "custom", path: ["repeat"], message: "mismatch" });
  });
type Values = z.infer<typeof Schema>;

/**
 * Owner only. Sets / removes the owner till PIN (the PIN that opens the till for the owner with no internet).
 * The server keeps the hash and sends the verifier back with the next sync; nothing is computed or stored here.
 */
export function OwnerTillPinCard() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const { db, state, syncNow } = useSync();
  const online = canUseOnlineOnly(state.connectivity);
  const row = useLiveQuery(async () => (db && user ? db.settings.get(user.storeId) : undefined), [db, user?.storeId]);
  // What the server answered, until the synced row catches up.
  const [serverSaid, setServerSaid] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorVars, setErrorVars] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);

  const form = useForm<Values>({ resolver: zodResolver(Schema), defaultValues: { pin: "", repeat: "", accountPin: "" } });
  const { register, handleSubmit, reset, formState, setError: setFieldError } = form;

  if (user?.posRole !== "owner") return null;
  const hasPin = serverSaid ?? !!row?.owner_pin_verifier;
  const tx = t as unknown as (key: string, opts?: Record<string, unknown>) => string;

  const run = async (pin: string | null, accountPin: string) => {
    setError(null);
    setBusy(pin === null ? "remove" : "save");
    try {
      const res = await setOwnerTillPin(pin, accountPin);
      if (res.ok) {
        setServerSaid(res.hasOwnerPin);
        reset({ pin: "", repeat: "", accountPin: "" });
        toast({ title: tx(res.hasOwnerPin ? "ownerPin.saved" : "ownerPin.removed") });
        syncNow(); // the till gets the verifier (or its removal) now
        return;
      }
      reset({ pin: "", repeat: "", accountPin: "" });
      if (res.code === "pin_locked") {
        setErrorVars({ minutes: Math.max(1, Math.ceil((res.retryAfter ?? 60) / 60)) });
        setError("pin_locked");
      } else if (res.code === "same_as_account_pin") setError("same_as_account_pin");
      else if (res.attemptsLeft !== undefined) {
        setErrorVars({ count: res.attemptsLeft });
        setError("attempts_left");
      } else if (res.code === "network") setError("network");
      else if (res.status === 400) setError("no_account_pin");
      else if (res.status === 403) setError("forbidden");
      else setError("generic");
    } catch {
      setError("network");
    } finally {
      setBusy(null);
    }
  };

  const onSave = handleSubmit((v) => {
    if (!v.pin) return setFieldError("pin", { type: "manual", message: "pin_invalid" });
    return run(v.pin, v.accountPin);
  });
  const onRemove = () => {
    // Only the Blink PIN is needed to remove it.
    const accountPin = form.getValues("accountPin");
    if (!accountPin) return setFieldError("accountPin", { type: "manual", message: "account_required" });
    return run(null, accountPin);
  };
  const fieldError = (name: keyof Values) => {
    const m = formState.errors[name]?.message;
    return m ? <p className="text-sm text-destructive">{tx(`ownerPin.errors.${m}`)}</p> : null;
  };
  const disabled = !online || busy !== null;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-lg">
            <KeyRound className="h-5 w-5 text-primary" aria-hidden />
            {t("ownerPin.title")}
          </CardTitle>
          <Badge variant={hasPin ? "default" : "secondary"}>{t(hasPin ? "ownerPin.statusSet" : "ownerPin.statusNotSet")}</Badge>
        </div>
        <CardDescription>{t("ownerPin.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSave} className="space-y-3" noValidate>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="owner-till-pin">{t("ownerPin.newPin")}</Label>
              <Input id="owner-till-pin" type="password" inputMode="numeric" autoComplete="off" maxLength={6} dir="ltr" disabled={disabled} {...register("pin")} />
              {fieldError("pin")}
            </div>
            <div className="space-y-2">
              <Label htmlFor="owner-till-pin-repeat">{t("ownerPin.repeatPin")}</Label>
              <Input id="owner-till-pin-repeat" type="password" inputMode="numeric" autoComplete="off" maxLength={6} dir="ltr" disabled={disabled} {...register("repeat")} />
              {fieldError("repeat")}
            </div>
          </div>
          <div className="space-y-2 sm:max-w-xs">
            <Label htmlFor="owner-till-account-pin">{t("ownerPin.accountPin")}</Label>
            <Input id="owner-till-account-pin" type="password" inputMode="numeric" autoComplete="off" maxLength={12} dir="ltr" disabled={disabled} {...register("accountPin")} />
            <p className="text-xs text-muted-foreground">{t("ownerPin.accountPinHelp")}</p>
            {fieldError("accountPin")}
          </div>
          {error && (
            <p className="text-sm text-destructive" role="alert">
              {tx(`ownerPin.errors.${error}`, errorVars)}
            </p>
          )}
          {!online && (
            <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground" role="status">
              <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{t("ownerPin.needsInternet")}</span>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={disabled}>
              {busy === "save" && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("ownerPin.save")}
            </Button>
            {hasPin && (
              <Button type="button" variant="outline" disabled={disabled} onClick={onRemove}>
                {busy === "remove" && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                {t("ownerPin.remove")}
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
