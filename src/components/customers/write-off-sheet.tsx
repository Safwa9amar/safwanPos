"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { useMoneyWrites } from "@/hooks/use-money-writes";
import { roundMoney } from "@/lib/money";

interface WriteOffSheetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  customer: { id: string; name: string; balance: number };
}

/** Forgives part or all of a customer's debt. Owner only; see `writeOffDebt`. */
export function WriteOffSheet({ isOpen, onOpenChange, customer }: WriteOffSheetProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const writes = useMoneyWrites();
  const { formatCurrency } = useCurrency();
  const balance = roundMoney(customer.balance);
  const [amount, setAmount] = useState<string>(balance > 0 ? String(balance) : "");
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const value = Number(amount);
  const invalid = !(value > 0) || value > balance || reason.trim() === "";

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (invalid) return;
    setIsSaving(true);
    const result = await writes.writeOffDebt({ customerId: customer.id, amount: value, reason });
    setIsSaving(false);
    if (result.success) {
      toast({ title: t("debts.writeOffSuccess") });
      onOpenChange(false);
      setReason("");
    } else {
      toast({ variant: "destructive", title: t("debts.writeOffFailed"), description: result.error });
    }
  };

  return (
    <Sheet open={isOpen} onOpenChange={onOpenChange}>
      <SheetContent>
        <form onSubmit={handleSubmit}>
          <SheetHeader>
            <SheetTitle>{t("debts.writeOffFor", { name: customer.name })}</SheetTitle>
            <SheetDescription>{t("debts.writeOffDescription")}</SheetDescription>
          </SheetHeader>
          <div className="py-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="write-off-amount">{t("debts.writeOffAmount")}</Label>
              <Input
                id="write-off-amount"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                max={balance}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t("customers.currentBalance")}: {formatCurrency(balance)}
              </p>
              {value > balance && (
                <p className="text-sm text-destructive">{t("debts.writeOffTooMuch")}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="write-off-reason">{t("debts.reason")}</Label>
              <Textarea
                id="write-off-reason"
                maxLength={190}
                placeholder={t("debts.writeOffReasonPlaceholder")}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </div>
          <SheetFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSaving}>
              {t("pos.cancelButton")}
            </Button>
            <Button type="submit" variant="destructive" disabled={isSaving || invalid}>
              {isSaving && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t("debts.writeOff")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
