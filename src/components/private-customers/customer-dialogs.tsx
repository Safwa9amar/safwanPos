"use client";

import { useCallback, useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Copy, Loader2, RotateCcw } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { addCustomer, getInviteLink, resetInviteLink } from "@/app/store/customers/actions";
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
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { ApiInviteLink } from "@/lib/blink/types/private-customers";
import { customerErrorKey } from "@/lib/private-customers";
import { isFullLocalPhone, toIntlPhone } from "@/lib/riders";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const Schema = z.object({ phone: z.string().refine(isFullLocalPhone, "phone") });
type Values = z.infer<typeof Schema>;

/** "Add a customer": by phone; they get access once they sign up or log in to Blink. */
export function AddCustomerDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: () => void }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const form = useForm<Values>({ resolver: zodResolver(Schema), defaultValues: { phone: "" }, mode: "onChange" });

  const submit = form.handleSubmit(async ({ phone }) => {
    setSaving(true);
    const res = await addCustomer(toIntlPhone(phone));
    setSaving(false);
    if ("error" in res) {
      const key = customerErrorKey(res.code);
      toast({
        variant: "destructive",
        title: tx("private_customers.err_generic_title"),
        description: key ? tx(`private_customers.${key}`) : res.error,
      });
      return;
    }
    toast({ title: tx("private_customers.added") });
    form.reset({ phone: "" });
    onAdded();
    onClose();
  });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{tx("private_customers.add_title")}</DialogTitle>
          <DialogDescription>{tx("private_customers.add_intro")}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={submit} className="space-y-3">
            <FormField
              control={form.control}
              name="phone"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{tx("private_customers.phone_label")}</FormLabel>
                  <FormControl>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md border bg-muted px-2 py-2 text-sm text-muted-foreground" dir="ltr">
                        +213
                      </span>
                      <Input {...field} dir="ltr" inputMode="tel" autoComplete="off" placeholder="555 44 33 22" />
                    </div>
                  </FormControl>
                  <FormMessage>{form.formState.errors.phone ? tx("private_customers.phone_invalid") : null}</FormMessage>
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full" disabled={!form.formState.isValid || saving}>
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {tx("private_customers.add_cta")}
            </Button>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

/** The store's invite link and QR; customers who open it can request access. Reset rotates the code. */
export function InviteDialog({ open, onClose, storeName }: { open: boolean; onClose: () => void; storeName: string }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  const { toast } = useToast();
  const [link, setLink] = useState<ApiInviteLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    const res = await getInviteLink();
    if ("link" in res) setLink(res.link);
    else setError(res.error);
  }, []);
  useEffect(() => {
    if (open && !link) void load();
  }, [open, link, load]);

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast({ variant: "destructive", title: tx("private_customers.copy_failed") });
    }
  };

  const doReset = async () => {
    setResetting(true);
    const res = await resetInviteLink();
    setResetting(false);
    setConfirmReset(false);
    if ("link" in res) {
      setLink(res.link);
      toast({ title: tx("private_customers.reset_done") });
    } else {
      toast({ variant: "destructive", title: tx("private_customers.err_generic_title"), description: res.error });
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tx("private_customers.invite_title")}</DialogTitle>
            <DialogDescription>{tx("private_customers.invite_sub")}</DialogDescription>
          </DialogHeader>
          {error ? (
            <div className="space-y-2 py-4 text-center text-sm">
              <p className="text-destructive">{error}</p>
              <Button size="sm" variant="outline" onClick={() => void load()}>
                {tx("riders.retry")}
              </Button>
            </div>
          ) : !link ? (
            <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-muted-foreground" />
          ) : (
            <div className="space-y-3">
              <div className="mx-auto w-fit rounded-2xl border bg-white p-3" aria-label={storeName}>
                <QRCodeSVG value={link.url} size={200} level="M" marginSize={0} />
              </div>
              <div className="flex items-center gap-2 rounded-xl bg-muted/60 p-2">
                <p className="min-w-0 flex-1 truncate text-xs" dir="ltr">
                  {link.url}
                </p>
                <Button size="sm" variant="outline" onClick={() => void copy()}>
                  {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
                  {copied ? tx("private_customers.copied") : tx("private_customers.copy")}
                </Button>
              </div>
              <Button variant="ghost" className="w-full text-destructive hover:text-destructive" onClick={() => setConfirmReset(true)}>
                <RotateCcw className="h-4 w-4" />
                {tx("private_customers.reset")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tx("private_customers.reset_title")}</AlertDialogTitle>
            <AlertDialogDescription>{tx("private_customers.reset_body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tx("riders.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={resetting}
              onClick={(e) => {
                e.preventDefault();
                void doReset();
              }}
            >
              {resetting && <Loader2 className="h-4 w-4 animate-spin" />}
              {tx("private_customers.reset")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
