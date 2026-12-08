"use client";

import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Ban, Check, Clock, History, Printer, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useCurrency } from "@/hooks/use-currency";
import { usePrintReceipt } from "@/hooks/use-print-receipt";
import { useToast } from "@/hooks/use-toast";
import { cancelSaleLocal, type CancelReason } from "@/lib/offline/cancel-sale";
import { isOfflineBlocked } from "@/lib/offline/offline-blocked";
import { markRefusedSeen, recentTillSales, type SaleSyncState, type TillSaleRow } from "@/lib/offline/till-sales";
import type { ReceiptSale } from "@/lib/print/templates/receipt";
import { useActor, usePermission } from "@/hooks/use-permission";

const REASONS: CancelReason[] = ["mistake", "customer_return", "wrong_items", "duplicate", "other"];
const MARK: Record<SaleSyncState, { icon: typeof Clock; tone: string }> = {
  waiting: { icon: Clock, tone: "text-amber-700" },
  sent: { icon: Check, tone: "text-emerald-700" },
  review: { icon: TriangleAlert, tone: "text-sky-700" },
  refused: { icon: Ban, tone: "text-red-600" },
};

/** "This till's sales": works with no internet, because it only reads this PC's copy. */
export function TillSalesSheet() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { db, syncNow } = useSync();
  const { formatCurrency } = useCurrency();
  const { print } = usePrintReceipt();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState<TillSaleRow | null>(null);
  const [reason, setReason] = useState<CancelReason>("mistake");
  const [note, setNote] = useState("");

  // Opening the list is "seeing" the refused records: the header problem mark goes away.
  useEffect(() => {
    if (open && db) void markRefusedSeen(db);
  }, [open, db]);

  const rows = useLiveQuery(async () => (db && open ? recentTillSales(db) : []), [db, open]) ?? [];
  const canCancel = usePermission("sale_cancel");
  const actor = useActor();

  const confirmCancel = async () => {
    if (!db || !user || !cancelling) return;
    try {
      await cancelSaleLocal(db, {
        saleId: cancelling.sale.id,
        reason,
        note,
        by: { staffId: user.staff?.id ?? null, name: user.name || user.ownerName || t("roles.owner"), role: actor },
      });
      syncNow();
      toast({ title: t("pos.tillSales.cancelled", { receipt: cancelling.sale.receiptNo }) });
      setCancelling(null);
      setNote("");
    } catch (e) {
      toast({ variant: "destructive", title: t("pos.tillSales.cancelFailed"), description: isOfflineBlocked(e) ? t("offline.blocked.error") : e instanceof Error ? e.message : "" });
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm">
          <History className="h-4 w-4" aria-hidden />
          {t("pos.tillSales.open")}
        </Button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-3 sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{t("pos.tillSales.title")}</SheetTitle>
          <SheetDescription>{t("pos.tillSales.subtitle")}</SheetDescription>
        </SheetHeader>

        {cancelling ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">{t("pos.tillSales.cancelTitle", { receipt: cancelling.sale.receiptNo })}</p>
            <Select value={reason} onValueChange={(v) => setReason(v as CancelReason)}>
              <SelectTrigger aria-label={t("pos.tillSales.reason")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {t(`pos.tillSales.reasons.${r}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={t("pos.tillSales.note")} />
            <div className="flex gap-2">
              <Button variant="destructive" onClick={() => void confirmCancel()}>
                {t("pos.tillSales.confirmCancel")}
              </Button>
              <Button variant="ghost" onClick={() => setCancelling(null)}>
                {t("pos.tillSales.back")}
              </Button>
            </div>
          </div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("pos.tillSales.empty")}</p>
        ) : (
          <ul className="flex flex-col divide-y overflow-y-auto">
            {rows.map((row) => {
              const { icon: Icon, tone } = MARK[row.state];
              const total = row.sale.totalAmount - row.sale.discount;
              return (
                <li key={row.sale.id} className="flex flex-wrap items-center gap-2 py-3">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className={row.sale.cancellation ? "text-sm font-medium line-through" : "text-sm font-medium"}>
                      <bdi>#{row.sale.receiptNo}</bdi> · {formatCurrency(total)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(row.sale.saleDate).toLocaleString(i18n.language, { dateStyle: "short", timeStyle: "short" })}
                      {row.sale.cashier?.name ? ` · ${row.sale.cashier.name}` : ""}
                      {row.sale.cancellation ? ` · ${t("pos.tillSales.cancelledMark")}` : ""}
                    </span>
                    {row.note || row.sale.refused ? (
                      <span className="text-xs text-red-600">
                        {t("pos.tillSales.refusedWhy")} <bdi>{row.note ?? row.sale.refused?.error ?? row.sale.refused?.code}</bdi>
                      </span>
                    ) : null}
                  </div>
                  <span className={`flex items-center gap-1 text-xs ${tone}`}>
                    <Icon className="h-4 w-4" aria-hidden />
                    {t(`pos.tillSales.state.${row.state}`)}
                  </span>
                  <Button size="icon" variant="ghost" aria-label={t("pos.tillSales.reprint")} onClick={() => void print(row.sale as unknown as ReceiptSale)}>
                    <Printer className="h-4 w-4" aria-hidden />
                  </Button>
                  {canCancel && !row.sale.cancellation && !row.sale.refused && (
                    <Button size="sm" variant="ghost" onClick={() => setCancelling(row)}>
                      {t("pos.tillSales.cancel")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}
