
"use client";

import { useShortcut } from "@/hooks/use-shortcuts";
import { ShortcutHint } from "@/components/shell/shortcut-hint";
import { useState, useEffect } from "react";
import type { ProductOption, SupplierCredit, SupplierPayment, SupplierWithDetails } from "@/lib/blink/types/suppliers";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Banknote, ChevronLeft, FilePlus2, HandCoins, MoreVertical, Pencil, Phone } from "lucide-react";
import { useTranslation } from "@/hooks/use-translation";
import { SupplierSheet } from "./supplier-sheet";
import { PurchaseOrderList } from "./purchase-order-list";
import { useCurrency } from "@/hooks/use-currency";
import { cn } from "@/lib/utils";
import { SupplierPaymentSheet } from "./supplier-payment-sheet";
import { SupplierCreditSheet } from "./supplier-credit-sheet";
import { useRouter } from "next/navigation";
import { OnlineOnly } from "@/components/offline/online-only";
import { useIsOffline } from "@/hooks/use-is-offline";
import { ScanInvoiceButton } from "@/components/invoice-scan/scan-invoice-button";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "../ui/dropdown-menu";
import { SupplierAvatar, useDates } from "./supplier-ui";

interface SupplierDetailPageClientProps {
  initialSupplier: SupplierWithDetails;
  allProducts: ProductOption[];
}

const InfoRow = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex items-start justify-between gap-3 border-t py-2.5 text-sm first:border-t-0">
    <span className="shrink-0 text-muted-foreground">{label}</span>
    <span className="min-w-0 break-words text-end font-semibold">{value || "—"}</span>
  </div>
);

type HistoryTab = "all" | "orders" | "payments";

export function SupplierDetailPageClient({ initialSupplier, allProducts }: SupplierDetailPageClientProps) {
  const { t } = useTranslation();
  const router = useRouter();
  const offline = useIsOffline();
  const { formatCurrency } = useCurrency();
  const dates = useDates();
  const [tab, setTab] = useState<HistoryTab>("all");
  const [supplier, setSupplier] = useState<SupplierWithDetails>(initialSupplier);
  
  const [isSupplierSheetOpen, setIsSupplierSheetOpen] = useState(false);
  
  const [isPaymentSheetOpen, setIsPaymentSheetOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<SupplierPayment | null>(null);

  const [isCreditSheetOpen, setIsCreditSheetOpen] = useState(false);
  const [editingCredit, setEditingCredit] = useState<SupplierCredit | null>(null);


  useEffect(() => {
    setSupplier(initialSupplier);
  }, [initialSupplier]);

  const handleSheetChange = (setter: React.Dispatch<React.SetStateAction<boolean>>) => (open: boolean) => {
      // Nothing to reload: the screen reads this PC's copy, which a save updates at once.
      setter(open);
  }

  const handleEditPayment = (payment: SupplierPayment) => {
      setEditingPayment(payment);
      setIsPaymentSheetOpen(true);
  }
  
  // Credit adjustments are read only without internet (they are not queued).
  const handleEditCredit = (credit: SupplierCredit) => {
      if (offline) return;
      setEditingCredit(credit);
      setIsCreditSheetOpen(true);
  }

  const sortedHistory = [
    ...(supplier.purchaseOrders || []).map(po => ({ type: 'purchase' as const, date: po.orderDate, data: po })),
    ...(supplier.payments || []).map(p => ({ type: 'payment' as const, date: p.paymentDate, data: p })),
    ...(supplier.credits || []).map(c => ({ type: 'credit' as const, date: c.adjustmentDate, data: c }))
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const totalPurchaseValue = supplier.purchaseOrders.filter((po) => po.status !== "CANCELLED").reduce((sum, po) => sum + po.totalCost, 0);
  const totalPayments = supplier.payments.reduce((sum, p) => sum + p.amount, 0);
  const owed = Math.max(supplier.balance, 0);
  // Of everything charged so far (what is paid + what is still owed), the share that is paid.
  const paidShare = totalPayments + owed > 0 ? Math.round((totalPayments / (totalPayments + owed)) * 100) : supplier.purchaseOrders.length ? 100 : 0;
  const shownHistory = tab === "all" ? sortedHistory : sortedHistory.filter((e) => (tab === "orders" ? e.type === "purchase" : e.type !== "purchase"));
  const day = (d: Date | null) => (d ? dates.long(new Date(d)) : null);
  const openPayment = () => { setEditingPayment(null); setIsPaymentSheetOpen(true); };
  const tabs: HistoryTab[] = ["all", "orders", "payments"];
  useShortcut("supplier_payment", openPayment, !isPaymentSheetOpen);
  useShortcut("supplier_order", () => router.push(`/suppliers/new-purchase-order?supplier=${supplier.id}`));

  return (
    <div className="space-y-4 p-4 md:p-6">
      <Link href="/suppliers" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" /> {t("suppliers.r.title")}
      </Link>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 sm:gap-4 sm:p-5">
        <SupplierAvatar id={supplier.id} name={supplier.name} logoUrl={supplier.logoUrl} className="h-16 w-16 rounded-[20px] text-2xl" />
        <div className="min-w-0 flex-1 basis-40">
          <h1 className="break-words font-headline text-xl font-extrabold sm:text-2xl">{supplier.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {supplier.category && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">{supplier.category}</span>}
            {supplier.status !== "ACTIVE" && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">{t("suppliers.r.inactive")}</span>}
            {supplier.phone && <span className="tabular-nums" dir="ltr">{supplier.phone}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {supplier.phone && (
            <Button asChild variant="outline" size="icon" title={t("suppliers.r.call")}>
              <a href={`tel:${supplier.phone.replace(/\s+/g, "")}`} aria-label={t("suppliers.r.call")}><Phone className="h-4 w-4" /></a>
            </Button>
          )}
          <OnlineOnly inline>
            <ScanInvoiceButton supplierId={supplier.id} />
          </OnlineOnly>
          <Button variant="outline" onClick={() => router.push(`/suppliers/new-purchase-order?supplier=${supplier.id}`)}>
            <FilePlus2 className="me-2 h-4 w-4" />
            {t("suppliers.createPurchaseOrder")}
            <ShortcutHint id="supplier_order" className="ms-2" />
          </Button>
          <Button onClick={openPayment}>
            <Banknote className="me-2 h-4 w-4" />
            {t("suppliers.r.paySupplier")}
            <ShortcutHint id="supplier_payment" tone="onPrimary" className="ms-2" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon">
                <span className="sr-only">{t("actions.actions")}</span>
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={offline} onSelect={() => { setEditingCredit(null); setIsCreditSheetOpen(true); }}>
                <HandCoins className="me-2 h-4 w-4" /> {t("actions.add_credit_debt")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setIsSupplierSheetOpen(true)}>
                <Pencil className="me-2 h-4 w-4" /> {t("suppliers.r.editInfo")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0 space-y-4">
          <div className="rounded-2xl border bg-card p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("suppliers.r.youOwe")}</span>
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", owed > 0 ? "bg-primary/10 text-primary" : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300")}>
                {owed > 0 ? t("suppliers.r.filter.owed") : supplier.balance < 0 ? t("suppliers.r.inCredit", { amount: formatCurrency(-supplier.balance) }) : t("suppliers.r.settled")}
              </span>
            </div>
            <div className={cn("mt-1 text-3xl font-extrabold tabular-nums sm:text-4xl", owed > 0 ? "text-primary" : "text-emerald-600")}>{formatCurrency(owed)}</div>
            <div className="my-3 h-2.5 overflow-hidden rounded-full bg-primary/15" role="progressbar" aria-valuenow={paidShare} aria-valuemin={0} aria-valuemax={100} aria-label={t("suppliers.totalPaid")}>
              <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${paidShare}%` }} />
            </div>
            <div className="text-xs text-muted-foreground">{t("suppliers.r.paidOf", { paid: formatCurrency(totalPayments), total: formatCurrency(totalPayments + owed) })}</div>
            <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
              {[
                [t("suppliers.totalPurchaseValue"), formatCurrency(totalPurchaseValue)],
                [t("suppliers.totalPaid"), formatCurrency(totalPayments)],
                [t("suppliers.r.orders"), String(supplier.purchaseOrders.length)],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0 rounded-xl bg-muted/60 px-2.5 py-2.5 sm:px-3.5 sm:py-3">
                  <div className="text-xs text-muted-foreground">{label}</div>
                  <div className="truncate text-sm font-extrabold tabular-nums sm:text-lg">{value}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border bg-card">
            <div className="flex flex-wrap gap-1.5 px-4 pt-4">
              {tabs.map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={tab === k}
                  onClick={() => setTab(k)}
                  className={cn("rounded-lg px-3.5 py-2 text-sm font-bold text-muted-foreground transition-colors hover:bg-muted", tab === k && "bg-primary/10 text-primary hover:bg-primary/10")}
                >
                  {t(`suppliers.r.tab.${k}`)}
                </button>
              ))}
            </div>
            <div className="p-4 md:p-5">
              <PurchaseOrderList purchaseOrders={shownHistory} onEditPayment={handleEditPayment} onEditCredit={handleEditCredit} balance={tab === "all" ? supplier.balance : undefined} />
            </div>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border bg-card p-5">
          <h2 className="mb-2 text-[15px] font-extrabold">{t("suppliers.r.info")}</h2>
          <InfoRow label={t("suppliers.contactName")} value={supplier.contactName} />
          <InfoRow label={t("suppliers.phone")} value={supplier.phone && <span dir="ltr" className="tabular-nums">{supplier.phone}</span>} />
          <InfoRow label={t("suppliers.email")} value={supplier.email} />
          <InfoRow label={t("suppliers.address")} value={supplier.address} />
          <InfoRow label={t("suppliers.paymentTerms")} value={supplier.paymentTerms} />
          <InfoRow label={t("suppliers.deliverySchedule")} value={supplier.deliverySchedule} />
          <InfoRow label={t("suppliers.commChannel")} value={supplier.communicationChannel} />
          <InfoRow label={t("suppliers.taxId")} value={supplier.taxId} />
          {supplier.contractStartDate && <InfoRow label={t("suppliers.contractStart")} value={day(supplier.contractStartDate)} />}
          {supplier.contractEndDate && <InfoRow label={t("suppliers.contractEnd")} value={day(supplier.contractEndDate)} />}
          {supplier.qualityRating ? <InfoRow label={t("suppliers.qualityRating")} value={`${supplier.qualityRating} / 5`} /> : null}
          <InfoRow label={t("suppliers.paymentNotes")} value={supplier.notes} />
          <Button variant="outline" className="mt-3 w-full" onClick={() => setIsSupplierSheetOpen(true)}>
            <Pencil className="me-2 h-4 w-4" /> {t("suppliers.r.editInfo")}
          </Button>
        </div>
      </div>

      <SupplierSheet 
        isOpen={isSupplierSheetOpen}
        onOpenChange={handleSheetChange(setIsSupplierSheetOpen)}
        supplier={supplier}
      />

      <SupplierPaymentSheet
        isOpen={isPaymentSheetOpen}
        onOpenChange={handleSheetChange(setIsPaymentSheetOpen)}
        supplier={supplier}
        payment={editingPayment}
      />
      
      <SupplierCreditSheet
        isOpen={isCreditSheetOpen}
        onOpenChange={handleSheetChange(setIsCreditSheetOpen)}
        supplier={supplier}
        credit={editingCredit}
      />
    </div>
  );
}
