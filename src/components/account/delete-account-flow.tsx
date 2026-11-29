"use client";

import Link from "next/link";
import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, CheckCircle2, ChevronLeft, Loader2 } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";

import { requestAccountDeletion } from "@/app/account/actions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel } from "@/components/ui/form";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/context/auth-context";
import { useTranslation } from "@/hooks/use-translation";
import { DELETION_REASONS, FEEDBACK_MAX_LENGTH, isDeletionBlockCode, type DeletionBlockCode, type DeletionReason } from "@/lib/blink/types/account";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;
type Step = "confirm" | "feedback" | "success";

const Values = z.object({
  reason: z.enum(DELETION_REASONS).nullable(),
  feedback: z.string().max(FEEDBACK_MAX_LENGTH),
});
type FeedbackValues = z.infer<typeof Values>;

/** Where the server's refusal sends the merchant to fix it. */
const BLOCK_LINK: Partial<Record<DeletionBlockCode, { href: string; label: string }>> = {
  dues: { href: "/blink-cash", label: "account.notif.detail.open_blink_cash" },
  open_orders: { href: "/orders", label: "account.del.view_orders" },
};

/**
 * Delete account, like the app: what you lose, then why you leave (optional), then a confirmation.
 * Files the request (`POST /auth/account/deletion-request`); Blink staff complete it. A 409 (dues, open orders)
 * says what to settle first. On success the merchant signs out.
 */
export function DeleteAccountFlow() {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { logout } = useAuth();
  const [step, setStep] = useState<Step>("confirm");
  const [confirming, setConfirming] = useState(false);
  const [blocked, setBlocked] = useState<DeletionBlockCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const form = useForm<FeedbackValues>({ resolver: zodResolver(Values), defaultValues: { reason: null, feedback: "" } });
  const { isSubmitting } = form.formState;
  const feedbackLength = (useWatch({ control: form.control, name: "feedback" }) ?? "").length;

  const submit = async () => {
    setConfirming(false);
    setError(null);
    setBlocked(null);
    const { reason, feedback } = form.getValues();
    const res = await requestAccountDeletion(reason as DeletionReason | null, feedback);
    if ("error" in res) {
      if (res.status === 409 && isDeletionBlockCode(res.blocked)) setBlocked(res.blocked);
      else setError(res.error || tx("account.del.error_message"));
      return;
    }
    setStep("success");
  };

  const back = (
    <Link href="/account" className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
      <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
      {tx("account.dp.title")}
    </Link>
  );

  if (step === "success") {
    return (
      <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4 p-6 pt-16 text-center">
        <span className="flex h-24 w-24 items-center justify-center rounded-full bg-success/10 text-success">
          <CheckCircle2 className="h-12 w-12" aria-hidden />
        </span>
        <h1 className="text-2xl font-bold">{tx("account.del.success_title")}</h1>
        <p className="text-muted-foreground">{tx("account.del.success_description")}</p>
        <Button
          size="lg"
          className="mt-4 w-full"
          disabled={signingOut}
          onClick={() => {
            setSigningOut(true);
            void logout();
          }}
        >
          {signingOut && <Loader2 className="animate-spin" />}
          {tx("account.dp.delete_flow.success.logout_button")}
        </Button>
      </div>
    );
  }

  if (step === "confirm") {
    return (
      <div className="mx-auto w-full max-w-xl space-y-6 p-4 md:p-6">
        {back}
        <div className="flex flex-col items-center gap-4 text-center">
          <span className="flex h-24 w-24 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="h-11 w-11" aria-hidden />
          </span>
          <h1 className="text-2xl font-bold">{tx("account.dp.delete_flow.confirmation.heading")}</h1>
        </div>
        <ol className="space-y-4">
          {[1, 2, 3].map((n) => (
            <li key={n} className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold text-muted-foreground">{n}</span>
              <span className="pt-1 text-muted-foreground">{tx(`account.del.warning_${n}`)}</span>
            </li>
          ))}
        </ol>
        <div className="flex flex-col gap-2 pt-2">
          <Link href="/account" className={cn(buttonVariants({ size: "lg" }), "w-full")}>
            {tx("account.dp.delete_flow.confirmation.keep_account")}
          </Link>
          <Button variant="ghost" size="lg" className="w-full text-muted-foreground" onClick={() => setStep("feedback")}>
            {tx("account.dp.delete_flow.confirmation.continue_deletion")}
          </Button>
        </div>
      </div>
    );
  }

  const link = blocked ? BLOCK_LINK[blocked] : undefined;

  return (
    <div className="mx-auto w-full max-w-xl space-y-6 p-4 md:p-6">
      <button type="button" onClick={() => setStep("confirm")} className="inline-flex items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
        {tx("account.dp.delete_flow.confirmation.title")}
      </button>

      <div>
        <h1 className="text-2xl font-bold">{tx("account.dp.delete_flow.feedback.heading")}</h1>
        <p className="text-sm text-muted-foreground">{tx("account.dp.delete_flow.feedback.description")}</p>
      </div>

      <Form {...form}>
        <form
          onSubmit={form.handleSubmit(() => {
            setConfirming(true);
          })}
          className="space-y-5"
        >
          <FormField
            control={form.control}
            name="reason"
            render={({ field }) => (
              <FormItem>
                <FormControl>
                  <RadioGroup value={field.value ?? ""} onValueChange={field.onChange} className="gap-2">
                    {DELETION_REASONS.map((r) => (
                      <label
                        key={r}
                        htmlFor={`reason-${r}`}
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm transition-colors",
                          field.value === r ? "border-primary bg-primary/5" : "bg-card hover:bg-accent"
                        )}
                      >
                        <RadioGroupItem id={`reason-${r}`} value={r} />
                        {tx(`account.dp.delete_flow.feedback.reasons.${r}`)}
                      </label>
                    ))}
                  </RadioGroup>
                </FormControl>
              </FormItem>
            )}
          />

          <FormField
            control={form.control}
            name="feedback"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-xs uppercase tracking-wide text-muted-foreground">{tx("account.dp.delete_flow.feedback.feedback_label")}</FormLabel>
                <FormControl>
                  <Textarea
                    rows={4}
                    maxLength={FEEDBACK_MAX_LENGTH}
                    placeholder={tx("account.dp.delete_flow.feedback.feedback_placeholder")}
                    {...field}
                  />
                </FormControl>
                <p className="text-end text-xs text-muted-foreground" dir="ltr">
                  {feedbackLength}/{FEEDBACK_MAX_LENGTH}
                </p>
              </FormItem>
            )}
          />

          {blocked && (
            <div role="alert" className="space-y-2 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
              <p className="font-semibold text-destructive">{tx(blocked === "dues" ? "account.del.dues_title" : "account.del.orders_title")}</p>
              <p>{tx(blocked === "dues" ? "account.del.dues_message" : blocked === "open_orders" ? "account.del.orders_message" : "account.del.active_jobs_message")}</p>
              {link && (
                <Link href={link.href} className="inline-block font-semibold text-primary hover:underline">
                  {tx(link.label)}
                </Link>
              )}
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          )}

          <Button type="submit" variant="destructive" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="animate-spin" />}
            {tx("account.del.submit_button")}
          </Button>
        </form>
      </Form>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx("account.dp.delete_flow.feedback.title")}</AlertDialogTitle>
            <AlertDialogDescription>{tx("account.del.alert_message")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx("account.del.cancel")}</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: "destructive" })} onClick={() => void submit()}>
              {tx("account.del.submit_button")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
