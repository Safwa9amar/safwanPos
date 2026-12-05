"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { useMoneyWrites } from "@/hooks/use-money-writes";

interface VoidPaymentDialogProps {
  payment: { id: string; amount: number } | null;
  onOpenChange: (open: boolean) => void;
}

/**
 * Voids a payment or write-off entered by mistake. The amount goes back onto
 * the customer's balance and the entry stays in the history, struck through.
 */
export function VoidPaymentDialog({ payment, onOpenChange }: VoidPaymentDialogProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const writes = useMoneyWrites();
  const { formatCurrency } = useCurrency();
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const close = (open: boolean) => {
    if (!open) setReason("");
    onOpenChange(open);
  };

  const handleVoid = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!payment || reason.trim() === "") return;
    setIsSaving(true);
    const result = await writes.voidPayment({ paymentId: payment.id, reason });
    setIsSaving(false);
    if (result.success) {
      toast({ title: t("debts.voidSuccess") });
      close(false);
    } else {
      toast({ variant: "destructive", title: t("debts.voidFailed"), description: result.error });
    }
  };

  return (
    <Dialog open={payment !== null} onOpenChange={close}>
      <DialogContent>
        <form onSubmit={handleVoid} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t("debts.voidTitle")}</DialogTitle>
            <DialogDescription>
              {payment && t("debts.voidDescription", { amount: formatCurrency(payment.amount) })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="void-reason">{t("debts.reason")}</Label>
            <Textarea
              id="void-reason"
              maxLength={190}
              placeholder={t("debts.voidReasonPlaceholder")}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)} disabled={isSaving}>
              {t("pos.cancelButton")}
            </Button>
            <Button type="submit" variant="destructive" disabled={isSaving || reason.trim() === ""}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("debts.void")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
