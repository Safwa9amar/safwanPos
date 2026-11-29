"use client";

import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, Loader2 } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { changePin, getPinState, setupPin } from "@/app/settings/profile/actions";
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
  const form = useForm<PinValues>({ resolver: zodResolver(Values), defaultValues: EMPTY });
  const { isSubmitting } = form.formState;

  useEffect(() => {
    let live = true;
    void getPinState().then((s) => {
      // Couldn't tell: offer "change" (it answers "PIN not set up" if there is none) alongside the switch below.
      if (live) setHasPin(s ? s.hasPin : true);
    });
    return () => {
      live = false;
    };
  }, []);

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
      if (res.retryAfter != null || res.code === "pin_locked") {
        const minutes = Math.max(1, Math.ceil((res.retryAfter ?? 60) / 60));
        setFormError(tx("account.pin.err_locked", { minutes }));
      } else if (res.status === 403 && res.attemptsLeft != null) {
        setFormError(tx("account.pin.err_wrong", { count: res.attemptsLeft }));
      } else if (res.status === 403) {
        setFormError(tx("account.pin.err_wrong_plain"));
      } else if (res.status === 400 && /not set up/i.test(res.error)) {
        // The server has no PIN yet: switch to creating one.
        setHasPin(false);
        form.reset(EMPTY);
        setFormError(tx("account.pin.err_not_set"));
      } else {
        setFormError(res.error);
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
          {tx(creating ? "account.pin.create_title" : "account.pin.change_title")}
        </CardTitle>
        <CardDescription>{tx("account.pin.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {hasPin === null ? (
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
              </div>
            </form>
          </Form>
        )}
      </CardContent>
    </Card>
  );
}
