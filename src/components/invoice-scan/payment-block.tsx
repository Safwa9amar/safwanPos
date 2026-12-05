"use client";

import { Check } from "lucide-react";

import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import { paidNow, type PaymentMode, type ReviewState } from "@/lib/invoice-scan/review";
import { roundMoney } from "@/lib/money";
import { NumInput } from "./num-input";
import { Segmented } from "./segmented";

/** Payment to the supplier (full / partial / credit) with the balance before -> after, or the direct-purchase note. */
export function PaymentBlock({
  state,
  total,
  balanceBefore,
  supplierName,
  onChange,
}: {
  state: ReviewState;
  total: number;
  balanceBefore: number;
  supplierName: string;
  onChange: (patch: Partial<ReviewState>) => void;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();

  if (state.kind === "direct") {
    return (
      <Card className="flex items-start gap-3 p-4">
        <Check className="mt-0.5 h-4 w-4 text-success" />
        <div>
          <p className="text-sm font-semibold">{t("invoice_scan.payment.paid_now")}</p>
          <p className="text-sm text-muted-foreground">{t("invoice_scan.payment.direct_note")}</p>
        </div>
      </Card>
    );
  }

  const paid = paidNow(state, total);
  const after = roundMoney(balanceBefore + total - paid);
  const options: { value: PaymentMode; label: string }[] = [
    { value: "full", label: t("invoice_scan.payment.full") },
    { value: "partial", label: t("invoice_scan.payment.partial") },
    { value: "credit", label: t("invoice_scan.payment.credit") },
  ];

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Label className="text-sm font-semibold">{t("invoice_scan.payment.title")}</Label>
        <Segmented
          value={state.paymentMode}
          onChange={(paymentMode) => onChange({ paymentMode })}
          options={options}
          label={t("invoice_scan.payment.title")}
        />
      </div>
      {state.paymentMode === "partial" && (
        <div className="flex items-center gap-2">
          <Label htmlFor="scan-paid" className="text-sm text-muted-foreground">
            {t("invoice_scan.payment.amount_paid")}
          </Label>
          <NumInput
            id="scan-paid"
            value={state.paymentAmount}
            onChange={(paymentAmount) => onChange({ paymentAmount })}
            className="w-32"
            flagged={(state.paymentAmount ?? 0) <= 0 || (state.paymentAmount ?? 0) > total}
          />
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {t("invoice_scan.payment.balance", {
          name: supplierName,
          before: formatCurrency(balanceBefore),
          after: formatCurrency(after),
        })}
      </p>
    </Card>
  );
}
