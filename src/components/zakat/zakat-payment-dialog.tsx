"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useZakatWrites } from "@/hooks/use-zakat-writes";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { roundMoney } from "@/lib/money";
import { ZAKAT_CHANNELS, type ZakatAssessment } from "@/lib/blink/types/zakat";

const PaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  paidAt: z.string().min(1),
  channel: z.enum(["zakat_fund", "mosque", "direct", "charity", "other"]),
  recipient: z.string().max(120).optional(),
  note: z.string().max(500).optional(),
});
type PaymentValues = z.infer<typeof PaymentSchema>;

const CATEGORIES = ["fuqara", "masakin", "workers", "hearts", "slaves", "debtors", "path", "wayfarer"] as const;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  today: string;
  assessment: ZakatAssessment | null;
  onSaved: () => void;
}

export function ZakatPaymentDialog({ open, onOpenChange, today, assessment, onSaved }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const writes = useZakatWrites();

  const remaining = assessment ? roundMoney(Math.max(0, assessment.zakat_due - assessment.paid)) : 0;

  const { register, handleSubmit, setValue, watch, formState } = useForm<PaymentValues>({
    resolver: zodResolver(PaymentSchema),
    defaultValues: {
      amount: remaining > 0 ? remaining : (undefined as unknown as number),
      paidAt: today,
      channel: "zakat_fund",
      recipient: "",
      note: "",
    },
  });

  const onSubmit = async (v: PaymentValues) => {
    const result = await writes.addPayment({
      amount: v.amount,
      paid_at: v.paidAt,
      channel: v.channel,
      ...(v.recipient?.trim() ? { recipient: v.recipient.trim() } : {}),
      ...(v.note?.trim() ? { note: v.note.trim() } : {}),
      ...(assessment ? { assessment_id: assessment.id } : {}),
    }, { assessments: assessment ? [assessment] : [] });
    if (result.status === "failed") {
      toast({ variant: "destructive", title: t("zakat.saveFailed"), description: result.error });
      return;
    }
    toast({ title: t("zakat.paymentSaved"), description: result.status === "queued" ? t("reports.savedOfflineDescription") : undefined });
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("zakat.give")}</DialogTitle>
          <DialogDescription>{t("zakat.recordOnly")}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="zp-amount">{t("zakat.amount")}</Label>
              <Input id="zp-amount" type="number" min="0" step="0.01" inputMode="decimal" {...register("amount")} />
              {formState.errors.amount && <p className="text-sm text-destructive">{t("zakat.invalidAmount")}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="zp-date">{t("zakat.paidOn")}</Label>
              <Input id="zp-date" type="date" {...register("paidAt")} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>{t("zakat.channel")}</Label>
            <Select value={watch("channel")} onValueChange={(c) => setValue("channel", c as PaymentValues["channel"])}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {ZAKAT_CHANNELS.map((c) => (
                  <SelectItem key={c} value={c}>{t(`zakat.channels.${c}`)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="zp-recipient">{t("zakat.recipient")}</Label>
            <Input id="zp-recipient" {...register("recipient")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="zp-note">{t("zakat.note")}</Label>
            <Input id="zp-note" {...register("note")} />
          </div>

          <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
            <p className="font-semibold">{t("zakat.whereTitle")}</p>
            <p className="text-muted-foreground">{t("zakat.whereAlgeria")}</p>
            <p className="font-medium">{t("zakat.categoriesTitle")}</p>
            <ol className="list-decimal space-y-0.5 ps-5 text-muted-foreground">
              {CATEGORIES.map((c) => (
                <li key={c}>{t(`zakat.categories.${c}`)}</li>
              ))}
            </ol>
            <p className="text-xs text-muted-foreground">{t("zakat.recordOnly")}</p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={formState.isSubmitting}>
              {t("pos.cancelButton")}
            </Button>
            <Button type="submit" disabled={formState.isSubmitting}>
              {formState.isSubmitting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("zakat.recordPayment")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
