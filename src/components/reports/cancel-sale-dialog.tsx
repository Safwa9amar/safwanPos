"use client";

import { trackFeature } from "@/lib/usage";
import { useEffect, useState } from "react";
import { Ban, Loader2 } from "lucide-react";

import { useLiveQuery } from "dexie-react-hooks";

import { cancelSale, type CancelSaleResult } from "@/app/reports/actions";
import { OnlineOnly } from "@/components/offline/online-only";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { cancelSaleLocal } from "@/lib/offline/cancel-sale";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import { roundMoney } from "@/lib/money";
import type { SaleCancelReason, SaleHistoryRow } from "./sale-history-types";
import { useActor } from "@/hooks/use-permission";

export const CANCEL_REASONS: SaleCancelReason[] = ["mistake", "customer_return", "wrong_items", "duplicate", "other"];
const NOTE_MAX = 300;

interface CancelSaleDialogProps {
  sale: SaleHistoryRow | null;
  onOpenChange: (open: boolean) => void;
  /** Called with the server's figures once the sale is cancelled. */
  onCancelled: (saleId: string, reason: SaleCancelReason, note: string, result: CancelSaleResult) => void;
}

/**
 * Refund flow for a sale: reason + note, and a plain summary of what will happen (computed from
 * the sale — the server's own figures are what the toast reports afterwards).
 */
export function CancelSaleDialog({ sale, onOpenChange, onCancelled }: CancelSaleDialogProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const actor = useActor();
  const [reason, setReason] = useState<SaleCancelReason>("mistake");
  const [note, setNote] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);
  const { db } = useSync();
  const { user } = useAuth();
  // A sale made on this till is cancelled here (stock and debt go back on this PC at once, the server is told when it can be);
  // an older sale only the server knows needs the internet.
  const local = useLiveQuery(async () => (db && sale ? !!(await db.sales.get(sale.id)) : false), [db, sale?.id]);

  // A fresh form for every sale.
  useEffect(() => {
    if (sale) {
      setReason("mistake");
      setNote("");
    }
  }, [sale]);

  if (!sale) return null;

  const net = roundMoney(sale.totalAmount - sale.discount);
  const debt = sale.paymentType === "CREDIT" && sale.customerId ? Math.max(0, roundMoney(net - sale.amountPaid)) : 0;
  const itemCount = sale.items.length;
  const customerName = sale.customer?.name ?? t("history.walkInCustomer");

  const handleConfirm = async () => {
    setIsCancelling(true);
    if (db && user) {
      const mine = await db.sales.get(sale.id);
      if (mine) {
        try {
          await cancelSaleLocal(db, { saleId: sale.id, reason, note, by: { staffId: user.staff?.id ?? null, name: user.name ?? "Owner", role: actor } });
          setIsCancelling(false);
          trackFeature("sale.cancel");
          const result: CancelSaleResult = { receiptNo: sale.receiptNo, restockedItems: itemCount, refundCash: sale.amountPaid, refundCredit: debt };
          onCancelled(sale.id, reason, note.trim(), result);
          toast({
            title: t("history.cancel.successTitle"),
            description: t("history.cancel.successDescription", { receipt: `#${result.receiptNo}`, items: result.restockedItems, cash: formatCurrency(result.refundCash), credit: formatCurrency(result.refundCredit) }),
          });
          onOpenChange(false);
        } catch (e) {
          setIsCancelling(false);
          const code = e instanceof Error ? e.message : "";
          toast({ variant: "destructive", title: t("history.error"), description: code === "already_cancelled" ? t("history.cancel.alreadyCancelled") : code === "not_allowed" ? t("history.cancel.forbidden") : t("history.cancel.failed") });
          if (code === "already_cancelled") onOpenChange(false);
        }
        return;
      }
    }
    const res = await cancelSale(sale.id, reason, note);
    setIsCancelling(false);
    if (res.success) {
      trackFeature("sale.cancel");
      onCancelled(sale.id, reason, note.trim(), res.result);
      toast({
        title: t("history.cancel.successTitle"),
        description: t("history.cancel.successDescription", {
          receipt: `#${res.result.receiptNo}`,
          items: res.result.restockedItems,
          cash: formatCurrency(res.result.refundCash),
          credit: formatCurrency(res.result.refundCredit),
        }),
      });
      onOpenChange(false);
      return;
    }
    toast({
      variant: "destructive",
      title: t("history.error"),
      description:
        res.code === "already_cancelled"
          ? t("history.cancel.alreadyCancelled")
          : res.code === "forbidden"
            ? t("history.cancel.forbidden")
            : t("history.cancel.failed"),
    });
    // Someone else cancelled it first: the row is stale, close and let the next refresh show it.
    if (res.code === "already_cancelled") onOpenChange(false);
  };

  return (
    <Dialog open={!!sale} onOpenChange={(open) => !isCancelling && onOpenChange(open)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Ban className="h-5 w-5 text-destructive" />
            <span>
              {t("history.cancel.title")} <bdi>#{sale.receiptNo}</bdi>
            </span>
          </DialogTitle>
          <DialogDescription>{t("history.cancel.description")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>{t("history.cancel.reason")}</Label>
            <RadioGroup value={reason} onValueChange={(v) => setReason(v as SaleCancelReason)} className="gap-2">
              {CANCEL_REASONS.map((r) => (
                <div key={r} className="flex items-center gap-2">
                  <RadioGroupItem value={r} id={`cancel-reason-${r}`} />
                  <Label htmlFor={`cancel-reason-${r}`} className="font-normal cursor-pointer">
                    {t(`history.cancel.reasons.${r}`)}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </div>

          <div className="space-y-2">
            <Label htmlFor="cancel-note">{t("history.cancel.note")}</Label>
            <Textarea
              id="cancel-note"
              value={note}
              maxLength={NOTE_MAX}
              rows={2}
              placeholder={t("history.cancel.notePlaceholder")}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm space-y-1">
            <p className="font-semibold">{t("history.cancel.summary")}</p>
            <ul className="list-disc ps-5 space-y-1">
              <li>{t("history.cancel.restock", { count: itemCount })}</li>
              {sale.amountPaid > 0 && (
                <li>{t("history.cancel.refundCash", { amount: formatCurrency(sale.amountPaid) })}</li>
              )}
              {debt > 0 && (
                <li>{t("history.cancel.refundDebt", { amount: formatCurrency(debt), name: customerName })}</li>
              )}
              {sale.amountPaid <= 0 && debt <= 0 && <li>{t("history.cancel.nothingToRefund")}</li>}
            </ul>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" disabled={isCancelling} onClick={() => onOpenChange(false)}>
            {t("history.cancel.keep")}
          </Button>
          {local ? (
            <Button type="button" variant="destructive" disabled={isCancelling} onClick={handleConfirm}>
              {isCancelling ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Ban className="me-2 h-4 w-4" />}
              {t("history.cancel.confirm")}
            </Button>
          ) : (
            <OnlineOnly>
              <Button type="button" variant="destructive" disabled={isCancelling} onClick={handleConfirm}>
                {isCancelling ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Ban className="me-2 h-4 w-4" />}
                {t("history.cancel.confirm")}
              </Button>
            </OnlineOnly>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
