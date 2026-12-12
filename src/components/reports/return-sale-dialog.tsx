"use client";

import { trackFeature } from "@/lib/usage";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, Minus, PackageX, Plus, Printer, Undo2 } from "lucide-react";

import { returnSaleItems } from "@/app/reports/actions";
import { OnlineOnly } from "@/components/offline/online-only";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCurrency } from "@/hooks/use-currency";
import { usePrintReturnSlip } from "@/hooks/use-print-return-slip";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { SaleReturnPatch } from "@/lib/blink/sale-returns";
import { isWeightedUnit } from "@/lib/blink/types/catalog";
import { roundMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  clampReturnQty,
  lineReturnAmount,
  priorRefunds,
  refundSplit,
  returnValue,
  returnableQty,
  roundQty,
} from "@/lib/sale-return";
import type { SaleHistoryRow, SaleReturnReason, SaleReturnRecord } from "./sale-history-types";

export const RETURN_REASONS: SaleReturnReason[] = ["customer_return", "wrong_items", "damaged", "other"];
const NOTE_MAX = 300;

interface ReturnSaleDialogProps {
  sale: SaleHistoryRow | null;
  onOpenChange: (open: boolean) => void;
  /** The server accepted the return: the page patches its copy of the sale and refreshes. */
  onReturned: (sale: SaleHistoryRow, patch: SaleReturnPatch, record: SaleReturnRecord) => void;
}

/** Quantity as text: whole for pieces, up to 3 decimals for weighed. */
const qtyText = (n: number) => String(roundQty(n));

/**
 * "Return items": the cashier picks how much of each line comes back, the dialog shows the refund (value, cash back,
 * debt removed) and the server does the work. Online only. The figures here are a preview; the server's answer is what
 * the result screen and the slip show.
 */
export function ReturnSaleDialog({ sale, onOpenChange, onReturned }: ReturnSaleDialogProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const printSlip = usePrintReturnSlip();
  // Typed text per line id ("" = none), so "1." can be typed.
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [restock, setRestock] = useState(true);
  const [reason, setReason] = useState<SaleReturnReason>("customer_return");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ record: SaleReturnRecord; row: SaleHistoryRow } | null>(null);
  const [printing, setPrinting] = useState(false);
  // One id per payload: a retry after a lost answer sends the same id (the server then returns the stored return, not a second one).
  const attempt = useRef<{ key: string; id: string } | null>(null);

  // A fresh form for every sale.
  const saleId = sale?.id;
  useEffect(() => {
    if (saleId) {
      setTyped({});
      setRestock(true);
      setReason("customer_return");
      setNote("");
      setDone(null);
      attempt.current = null;
    }
  }, [saleId]);

  const lines = useMemo(
    () =>
      (sale?.items ?? []).map((i) => ({
        ...i,
        returnable: returnableQty(i.quantity, i.returnedQuantity),
        weighed: isWeightedUnit((i.product.unit || "EACH").toUpperCase()),
      })),
    [sale]
  );
  const choices = lines.filter((l) => !l.isPack && l.returnable > 0);
  const packs = lines.filter((l) => l.isPack);

  const picked = useMemo(() => {
    const out: Record<string, number> = {};
    for (const l of lines) {
      const raw = Number.parseFloat((typed[l.id] ?? "").replace(",", "."));
      const q = l.isPack ? 0 : clampReturnQty(raw, l.returnable, l.weighed);
      if (q > 0) out[l.id] = q;
    }
    return out;
  }, [lines, typed]);

  if (!sale) return null;

  const discount = sale.discount;
  const total = sale.totalAmount;
  const prior = priorRefunds(sale.returns);
  const value = returnValue(lines, picked, total, discount);
  const split = refundSplit(value, {
    totalAmount: total,
    discount,
    paymentType: sale.paymentType,
    amountPaid: sale.amountPaid,
    hasCustomer: !!sale.customerId,
    priorRefundCash: prior.cash,
    priorRefundCredit: prior.credit,
  });
  const selected = Object.keys(picked).length;

  const setQty = (id: string, q: number, weighed: boolean, returnable: number) => setTyped((p) => ({ ...p, [id]: q > 0 ? qtyText(clampReturnQty(q, returnable, weighed)) : "" }));

  const handleConfirm = async () => {
    if (selected === 0 || busy) return;
    const payload = {
      lines: Object.entries(picked).map(([saleItemId, quantity]) => ({ saleItemId, quantity })),
      reason,
      note: note.trim() || undefined,
      restock,
    };
    const key = JSON.stringify(payload);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    const res = await returnSaleItems(sale.id, { returnId: attempt.current.id, ...payload });
    setBusy(false);
    if (!res.success) {
      toast({ variant: "destructive", title: t("history.error"), description: t(`history.return.errors.${res.code}`) });
      // The sale changed under us (cancelled, or returned elsewhere): the form is stale.
      if (res.code === "already_cancelled" || res.code === "over_return" || res.code === "not_found") onOpenChange(false);
      return;
    }
    trackFeature("sale.return");
    onReturned(sale, res.sale, res.return);
    setDone({ record: res.return, row: sale });
  };

  const handlePrint = async () => {
    if (!done) return;
    setPrinting(true);
    try {
      const { record, row } = done;
      await printSlip({
        receiptNo: row.receiptNo,
        saleDate: row.saleDate,
        returnedAt: record.createdAt,
        shop: row.user.companyProfile,
        shopName: row.user.name,
        customerName: row.customer?.name ?? null,
        lines: record.lines.map((l) => ({ title: l.title, quantity: l.quantity, unit: row.items.find((i) => i.id === l.saleItemId)?.product.unit ?? "EACH", unitPrice: l.unitPrice, amount: l.amount })),
        amount: record.amount,
        refundCash: record.refundCash,
        refundCredit: record.refundCredit,
        reasonLabel: record.reason ? t(`history.return.reasons.${record.reason}`) : "",
        note: record.note,
        staffName: record.staffName,
        restock: record.restock,
      });
    } catch (e) {
      console.error("Failed to print the return slip:", e);
    } finally {
      setPrinting(false);
    }
  };

  const unitLabel = (unit: string) => (unit && unit.toUpperCase() !== "EACH" ? ` ${unit}` : "");

  // ── Result screen ──
  if (done) {
    const { record } = done;
    return (
      <Dialog open onOpenChange={(open) => !open && onOpenChange(false)}>
        <DialogContent className="gap-0 p-0 sm:max-w-md">
          <DialogHeader className="px-5 pb-3 pt-5 sm:px-6">
            <DialogTitle className="flex items-center gap-2">
              <Check className="h-5 w-5 text-green-600" />
              {t("history.return.resultTitle")}
            </DialogTitle>
            <DialogDescription>
              <bdi>#{done.row.receiptNo}</bdi> · {t("history.return.resultValue", { amount: formatCurrency(record.amount) })}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 px-5 pb-4 sm:px-6">
            {record.refundCash > 0 && (
              <div className="rounded-2xl bg-primary/5 p-4 text-center">
                <p className="text-sm text-muted-foreground">{t("history.return.backInCash")}</p>
                <p className="whitespace-nowrap text-3xl font-extrabold tabular-nums text-primary">{formatCurrency(record.refundCash)}</p>
              </div>
            )}
            {record.refundCredit > 0 && (
              <div className="rounded-2xl border p-4 text-center">
                <p className="text-sm text-muted-foreground">{t("history.return.removedFromDebt")}</p>
                <p className="whitespace-nowrap text-2xl font-bold tabular-nums">{formatCurrency(record.refundCredit)}</p>
              </div>
            )}
            {record.refundCash <= 0 && record.refundCredit <= 0 && <p className="text-center text-sm text-muted-foreground">{t("history.return.nothingToRefund")}</p>}
            <p className="text-center text-xs text-muted-foreground">{record.restock ? t("history.return.slip.restocked") : t("history.return.slip.notRestocked")}</p>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
            <Button type="button" className="h-11" onClick={() => onOpenChange(false)}>
              {t("history.return.done")}
            </Button>
            <Button type="button" variant="outline" className="h-11" disabled={printing} onClick={handlePrint}>
              {printing ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Printer className="me-2 h-4 w-4" />}
              {t("history.return.print")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  const confirmLabel = split.cash > 0 ? t("history.return.confirmCash", { amount: formatCurrency(split.cash) }) : t("history.return.confirm");
  const disabledReason = selected === 0 ? t("history.return.needSelection") : null;

  return (
    <Dialog open={!!sale} onOpenChange={(open) => !busy && onOpenChange(open)}>
      <DialogContent className="gap-0 p-0 sm:max-w-2xl">
        <div className="flex max-h-[min(90dvh,calc(var(--vvh,100dvh)-1rem))] flex-col">
          <DialogHeader className="px-5 pb-3 pt-5 sm:px-6">
            <DialogTitle className="flex items-center gap-2">
              <Undo2 className="h-5 w-5" />
              <span>
                {t("history.return.title")} <bdi>#{sale.receiptNo}</bdi>
              </span>
            </DialogTitle>
            <DialogDescription>{t("history.return.description")}</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-4 sm:px-6">
            {choices.length === 0 && <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">{t("history.return.noneLeft")}</p>}

            <ul className="space-y-2">
              {choices.map((l) => {
                const q = picked[l.id] ?? 0;
                const refund = lineReturnAmount(q, l.price, total, discount);
                return (
                  <li key={l.id} className={cn("rounded-2xl border p-3", q > 0 && "border-primary bg-primary/5")}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words font-semibold">{l.product.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {t("history.return.sold", { qty: `${qtyText(l.quantity)}${unitLabel(l.product.unit)}` })}
                          {(l.returnedQuantity ?? 0) > 0 && <> · {t("history.return.alreadyReturned", { qty: qtyText(l.returnedQuantity ?? 0) })}</>}
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {t("history.return.unitPrice")}: <span className="whitespace-nowrap">{formatCurrency(l.price)}</span>
                        </p>
                      </div>
                      <p className={cn("whitespace-nowrap text-end font-bold tabular-nums", q === 0 && "text-muted-foreground")}>{formatCurrency(refund)}</p>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={t("history.return.less")} disabled={q <= 0 || busy} onClick={() => setQty(l.id, q - 1, l.weighed, l.returnable)}>
                        <Minus className="h-5 w-5" />
                      </Button>
                      <Input
                        type="text"
                        inputMode={l.weighed ? "decimal" : "numeric"}
                        dir="ltr"
                        aria-label={t("history.return.returnNow")}
                        placeholder="0"
                        value={typed[l.id] ?? ""}
                        disabled={busy}
                        onChange={(e) => setTyped((p) => ({ ...p, [l.id]: e.target.value }))}
                        onBlur={() => setQty(l.id, q, l.weighed, l.returnable)}
                        className="h-11 w-24 text-center text-lg font-semibold tabular-nums"
                      />
                      <Button type="button" variant="outline" size="icon" className="h-11 w-11 shrink-0" aria-label={t("history.return.more")} disabled={q >= l.returnable || busy} onClick={() => setQty(l.id, q + 1, l.weighed, l.returnable)}>
                        <Plus className="h-5 w-5" />
                      </Button>
                      <Button type="button" variant={q >= l.returnable ? "secondary" : "outline"} className="h-11" disabled={busy} onClick={() => setQty(l.id, l.returnable, l.weighed, l.returnable)}>
                        {t("history.return.all")} <span className="ms-1 tabular-nums" dir="ltr">({qtyText(l.returnable)})</span>
                      </Button>
                    </div>
                  </li>
                );
              })}
              {packs.map((l) => (
                <li key={l.id} className="rounded-2xl border border-dashed p-3 opacity-70">
                  <div className="flex items-start gap-2">
                    <PackageX className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0">
                      <p className="break-words font-semibold">{l.product.name}</p>
                      <p className="text-xs text-muted-foreground">{t("history.return.packDisabled")}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
              <Label htmlFor="return-restock" className="cursor-pointer font-medium">
                {t("history.return.restock")}
              </Label>
              <Switch id="return-restock" checked={restock} onCheckedChange={setRestock} disabled={busy} />
            </div>

            <div className="space-y-2">
              <Label>{t("history.return.reason")}</Label>
              <RadioGroup value={reason} onValueChange={(v) => setReason(v as SaleReturnReason)} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {RETURN_REASONS.map((r) => (
                  <div key={r} className="flex items-center gap-2 rounded-lg border p-2">
                    <RadioGroupItem value={r} id={`return-reason-${r}`} />
                    <Label htmlFor={`return-reason-${r}`} className="flex-1 cursor-pointer font-normal">
                      {t(`history.return.reasons.${r}`)}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            </div>

            <div className="space-y-2">
              <Label htmlFor="return-note">{t("history.return.note")}</Label>
              <Textarea id="return-note" value={note} maxLength={NOTE_MAX} rows={2} placeholder={t("history.return.notePlaceholder")} onChange={(e) => setNote(e.target.value)} />
            </div>
          </div>

          {/* Summary: always visible under the lines. */}
          <div className="space-y-2 border-t bg-muted/30 px-5 py-3 sm:px-6">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span>{t("history.return.valueReturned")}</span>
              <span className="whitespace-nowrap font-bold tabular-nums">{formatCurrency(value)}</span>
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span>{t("history.return.backInCash")}</span>
              <span className="whitespace-nowrap font-bold tabular-nums text-primary">{formatCurrency(split.cash)}</span>
            </div>
            {sale.paymentType === "CREDIT" && sale.customerId && (
              <div className="flex items-center justify-between gap-3 text-sm">
                <span>{t("history.return.removedFromDebt")}</span>
                <span className="whitespace-nowrap font-bold tabular-nums">{formatCurrency(split.credit)}</span>
              </div>
            )}
            {roundMoney(value) > 0 && <p className="text-xs text-muted-foreground">{t("history.return.previewNote")}</p>}
            {disabledReason && <p className="text-xs text-muted-foreground" role="status">{disabledReason}</p>}
          </div>

          <div className="flex flex-col-reverse gap-2 border-t px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
            <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => onOpenChange(false)}>
              {t("history.return.keep")}
            </Button>
            <OnlineOnly>
              <Button type="button" className="h-11" disabled={busy || selected === 0} onClick={handleConfirm}>
                {busy ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Undo2 className="me-2 h-4 w-4" />}
                <span className="whitespace-nowrap tabular-nums">{confirmLabel}</span>
              </Button>
            </OnlineOnly>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
