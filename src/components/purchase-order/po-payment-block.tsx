"use client";

import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/invoice-scan/segmented";
import { NumInput } from "@/components/invoice-scan/num-input";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";
import type { PaymentMode } from "@/lib/blink/types/purchase-order";
import { balanceAfter } from "@/lib/purchase-order/model";

/** Payment to the supplier when stock is received now: full / partly / on credit, with balance before → after. */
export function PoPaymentBlock({
  supplierName,
  owed,
  total,
  mode,
  amount,
  amountError,
  onMode,
  onAmount,
}: {
  supplierName: string;
  owed: number;
  total: number;
  mode: PaymentMode;
  amount: number | null;
  amountError: string | null;
  onMode: (m: PaymentMode) => void;
  onAmount: (a: number | null) => void;
}) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const after = balanceAfter(owed, total, mode, amount ?? 0);
  return (
    <div className="mb-3 space-y-2">
      <Label className="text-xs text-muted-foreground">{t("po.new.pay.title", { name: supplierName })}</Label>
      <Segmented
        value={mode}
        onChange={onMode}
        label={t("po.new.pay.title", { name: supplierName })}
        className="w-full"
        options={[
          { value: "full", label: t("po.new.pay.full") },
          { value: "partial", label: t("po.new.pay.partial") },
          { value: "credit", label: t("po.new.pay.credit") },
        ]}
      />
      {mode === "partial" && (
        <div className="flex items-center gap-2">
          <Label htmlFor="po-paid" className="text-sm text-muted-foreground">{t("po.new.pay.amount")}</Label>
          <NumInput id="po-paid" value={amount} onChange={onAmount} flagged={!!amountError} className="w-32" />
          {amountError && <span className="text-xs text-destructive">{amountError}</span>}
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t("po.new.pay.balance", { before: formatCurrency(owed), after: formatCurrency(after) })}</p>
    </div>
  );
}
