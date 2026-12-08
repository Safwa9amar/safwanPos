
"use client";

import { useShortcut } from "@/hooks/use-shortcuts";
import { ShortcutHint } from "@/components/shell/shortcut-hint";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Pencil, Banknote, Receipt, Ban, HandCoins, CalendarClock, Wrench, ChevronLeft, Phone } from "lucide-react";
import Link from "next/link";
import { formatTicket, repairCreditAsCharge } from "@/lib/repairs";
import { NeedsInternetNote } from "@/components/offline/needs-internet-note";
import { useIsOffline } from "@/hooks/use-is-offline";
import { useTranslation } from "@/hooks/use-translation";
import { CustomerSheet } from "./customer-sheet";
import type { CustomerWithDetails } from "@/lib/blink/types/customers";
import { useCurrency } from "@/hooks/use-currency";
import { roundMoney } from "@/lib/money";
import { PaymentSheet } from "./payment-sheet";
import { useDeepLink } from "@/hooks/use-deep-link";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/auth-context";
import { ageCustomerDebt } from "@/lib/debt-aging";
import { ReminderMenu } from "../debts/reminder-menu";
import { WriteOffSheet } from "./write-off-sheet";
import { VoidPaymentDialog } from "./void-payment-dialog";
import { SupplierAvatar, useDates } from "@/components/suppliers/supplier-ui";
import { usePermission } from "@/hooks/use-permission";

type HistoryTab = "all" | "sales" | "payments";

const InfoRow = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex items-start justify-between gap-3 border-t py-2.5 text-sm first:border-t-0">
    <span className="shrink-0 text-muted-foreground">{label}</span>
    <span className="min-w-0 break-words text-end font-semibold">{value || "—"}</span>
  </div>
);

export function CustomerDetailPageClient({ initialCustomer, shopName }: { initialCustomer: CustomerWithDetails; shopName: string | null }) {
  const { t } = useTranslation();
  // A repair ticket is a page that needs the internet: offline it is shown as plain text, with a note.
  const offline = useIsOffline();
  const { formatCurrency } = useCurrency();
  // Read straight from the prop: a server action's revalidation re-renders the
  // page with fresh data, which a copy in `useState` would silently ignore,
  // leaving the old balance on screen after a payment.
  const customer = initialCustomer;
  const { user } = useAuth();
  // Old ADMIN + PHONE_REPAIR gate (owner / manager / repair): the `expenses` permission has the same default (blink-server enforces it too).
  const isOwner = usePermission('expenses');
  const [isCustomerSheetOpen, setIsCustomerSheetOpen] = useState(false);
  const [isPaymentSheetOpen, setIsPaymentSheetOpen] = useState(false);
  const [isWriteOffOpen, setIsWriteOffOpen] = useState(false);
  useShortcut("customer_payment", () => setIsPaymentSheetOpen(true), !isPaymentSheetOpen);
  // Search palette "Record payment" (/customers/<id>?pay=1)
  useDeepLink("pay", () => setIsPaymentSheetOpen(true));
  const [paymentToVoid, setPaymentToVoid] = useState<{ id: string; amount: number } | null>(null);
  const [tab, setTab] = useState<HistoryTab>("all");
  const dates = useDates();

  // Which credit sales still make up the balance, and whether they are late.
  const aging = ageCustomerDebt(
    customer.balance,
    [
      ...customer.sales.filter(s => s.paymentType === 'CREDIT' && !s.cancelledAt),
      ...customer.repairJobs.map(repairCreditAsCharge).filter(r => r !== null),
    ],
    customer.createdAt
  );
  const unpaidBySale = new Map(aging.entries.map(e => [e.saleId, e]));

  const sortedHistory = [
    ...customer.sales.map(s => ({ type: 'sale' as const, date: s.saleDate, data: s })),
    ...customer.payments.map(p => ({ type: 'payment' as const, date: p.paymentDate, data: p })),
    ...customer.repairJobs.map(r => ({ type: 'repair' as const, date: r.collectedAt ?? r.createdAt, data: r }))
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const owes = customer.balance > 0;
  const limit = customer.creditLimit;
  // Of the credit allowed, how much is used (a limit of 0 with a debt is full).
  const usedShare = limit === null || !owes ? 0 : limit <= 0 ? 100 : Math.min(100, Math.round((customer.balance / limit) * 100));
  const shownHistory = tab === "all" ? sortedHistory : sortedHistory.filter((e) => (tab === "payments" ? e.type === "payment" : e.type !== "payment"));
  const dayKey = (d: Date) => new Date(d).toDateString();
  const tabs: HistoryTab[] = ["all", "sales", "payments"];
  const dueLine = (unpaid: { amount: number; dueDate: Date; overdue: boolean } | undefined) =>
    unpaid && (
      <span className={cn("inline-flex items-center gap-1", unpaid.overdue && "font-semibold text-destructive")}>
        <CalendarClock className="h-3.5 w-3.5" />
        {t("debts.unpaidDue", { amount: formatCurrency(unpaid.amount), date: dates.long(unpaid.dueDate) })}
        {unpaid.overdue && ` · ${t("debts.overdue")}`}
      </span>
    );

  return (
    <div className="space-y-4 p-4 md:p-6">
      <Link href="/customers" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" /> {t("customers.r.title")}
      </Link>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 sm:gap-4 sm:p-5">
        <SupplierAvatar id={customer.id} name={customer.name} className="h-16 w-16 rounded-full text-2xl" />
        <div className="min-w-0 flex-1 basis-40">
          <h1 className="break-words font-headline text-xl font-extrabold sm:text-2xl">{customer.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            {customer.blinkUserId && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold">{t("customers.r.onBlink")}</span>}
            {customer.phone ? <span className="tabular-nums" dir="ltr">{customer.phone}</span> : <span>{t("customers.customerDetails")}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {customer.phone && (
            <Button asChild variant="outline" size="icon" title={t("customers.r.call")}>
              <a href={`tel:${customer.phone.replace(/\s+/g, "")}`} aria-label={t("customers.r.call")}><Phone className="h-4 w-4" /></a>
            </Button>
          )}
          {owes && <ReminderMenu customer={customer} shopName={shopName} size="default" onAddPhone={() => setIsCustomerSheetOpen(true)} />}
          {owes && isOwner && (
            <Button variant="outline" onClick={() => setIsWriteOffOpen(true)}>
              <HandCoins className="me-2 h-4 w-4" />
              {t("debts.writeOff")}
            </Button>
          )}
          <Button onClick={() => setIsPaymentSheetOpen(true)}>
            <Banknote className="me-2 h-4 w-4" />
            {t("customers.addPayment")}
            <ShortcutHint id="customer_payment" tone="onPrimary" className="ms-2" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="min-w-0 space-y-4">
          <div className="rounded-2xl border bg-card p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("customers.r.owesYouLong")}</span>
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", owes ? "bg-primary/10 text-primary" : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300")}>
                {owes ? t("customers.amountDue") : customer.balance < 0 ? t("customers.r.inCredit", { amount: formatCurrency(-customer.balance) }) : t("customers.paidInFull")}
              </span>
            </div>
            <div className={cn("mt-1 text-3xl font-extrabold tabular-nums sm:text-4xl", owes ? "text-primary" : "text-emerald-600")}>{formatCurrency(Math.max(customer.balance, 0))}</div>
            {aging.overdueAmount > 0 && <p className="mt-1 text-sm font-semibold text-destructive">{t("debts.overdueAmount", { amount: formatCurrency(aging.overdueAmount) })}</p>}
            {/* A null limit means no ceiling; 0 means no credit at all, so the two must read differently. */}
            {limit !== null && (
              <>
                <div className="my-3 h-2.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={usedShare} aria-valuemin={0} aria-valuemax={100} aria-label={t("customers.creditLimit")}>
                  <div className={cn("h-full rounded-full transition-all", usedShare >= 100 ? "bg-destructive" : usedShare >= 80 ? "bg-amber-500" : "bg-primary")} style={{ width: `${usedShare}%` }} />
                </div>
                <div className="text-xs text-muted-foreground">{t("customers.creditRemaining", { amount: formatCurrency(Math.max(0, roundMoney(limit - customer.balance))) })}</div>
              </>
            )}
            <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
              {[
                [t("customers.creditLimit"), limit === null ? t("customers.noCreditLimit") : formatCurrency(limit)],
                [t("customers.r.salesCount"), String(customer.sales.filter((s) => !s.cancelledAt).length)],
                [t("customers.r.paid"), formatCurrency(roundMoney(customer.payments.filter((p) => !p.voidedAt && p.kind === "PAYMENT").reduce((sum, p) => sum + p.amount, 0)))],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0 rounded-xl bg-muted/60 px-2.5 py-2.5 sm:px-3.5 sm:py-3">
                  <div className="truncate text-xs text-muted-foreground">{label}</div>
                  <div className="truncate text-sm font-extrabold tabular-nums sm:text-lg">{value}</div>
                </div>
              ))}
            </div>
            {customer.lastRemindedAt && <p className="mt-3 text-xs text-muted-foreground">{t("debts.lastReminded")}: {dates.long(new Date(customer.lastRemindedAt))}</p>}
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
                  {t(`customers.r.tab.${k}`)}
                </button>
              ))}
            </div>
            <div className="p-4 md:p-5">
              {shownHistory.length === 0 ? (
                <p className="empty-text py-8 text-center text-muted-foreground">{t("customers.noTransactions")}</p>
              ) : (
                shownHistory.map((entry, index) => {
                  const date = new Date(entry.date);
                  const firstOfDay = index === 0 || dayKey(shownHistory[index - 1].date) !== dayKey(entry.date);
                  return (
                    <div key={`${entry.type}-${entry.data.id}`}>
                      {firstOfDay && <div className={cn("mb-1 text-xs font-bold text-muted-foreground", index > 0 && "mt-5")}>{dates.long(date)}</div>}
                      <div className={cn("flex flex-wrap items-start gap-3 py-3", !firstOfDay && "border-t")}>
                        {entry.type === "sale" && (() => {
                          const sale = entry.data;
                          const unpaid = unpaidBySale.get(sale.id);
                          return (
                            <>
                              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Receipt className="h-5 w-5" /></div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2 font-bold">
                                  <span>{t("customers.sale")} <bdi>#{sale.receiptNo}</bdi></span>
                                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", sale.paymentType === "CREDIT" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>{t(`customers.r.pay.${sale.paymentType}`)}</span>
                                  {sale.cancelledAt && <span className="rounded-full border border-destructive px-2 py-0.5 text-xs font-semibold text-destructive">{t("history.cancelled")}</span>}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                  <span>{dates.time(date)}</span>
                                  {dueLine(unpaid)}
                                </div>
                                <ul className="mt-1.5 space-y-0.5 text-sm text-muted-foreground">
                                  {sale.items.map((item) => (
                                    <li key={item.id} className="flex justify-between gap-3">
                                      <span className="flex min-w-0 gap-1"><span className="truncate">{item.product.name}</span><span className="shrink-0 tabular-nums">×{item.quantity}</span></span>
                                      <span className="shrink-0 tabular-nums">{formatCurrency(item.price * item.quantity)}</span>
                                    </li>
                                  ))}
                                  {sale.discount > 0 && (
                                    <li className="flex justify-between gap-3">
                                      <span>{t("receipt.discount")}</span>
                                      <span className="shrink-0 tabular-nums">−{formatCurrency(sale.discount)}</span>
                                    </li>
                                  )}
                                </ul>
                              </div>
                              {/* `totalAmount` is stored BEFORE the discount: show what the customer was actually charged. */}
                              <div className={cn("text-base font-extrabold tabular-nums", sale.cancelledAt && "text-muted-foreground line-through")}>{formatCurrency(roundMoney(sale.totalAmount - sale.discount))}</div>
                            </>
                          );
                        })()}
                        {entry.type === "repair" && (() => {
                          const repair = entry.data;
                          const unpaid = unpaidBySale.get(repair.id);
                          const title = `${t("repairs.repair")} ${formatTicket(repair.ticketNumber)}`;
                          return (
                            <>
                              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"><Wrench className="h-5 w-5" /></div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2 font-bold">
                                  {offline ? <span title={t("sync.needsInternet.repair")}>{title}</span> : <Link href={`/repairs/${repair.id}`} className="hover:underline">{title}</Link>}
                                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">{t(`repairs.statuses.${repair.status}`)}</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                  <span>{dates.time(date)} · {repair.deviceModel}</span>
                                  {repair.creditAmount > 0 && <span>· {t("repairs.leftOnAccount")}: {formatCurrency(repair.creditAmount)}</span>}
                                  {dueLine(unpaid)}
                                </div>
                                {offline && <NeedsInternetNote messageKey="sync.needsInternet.repair" />}
                              </div>
                              {repair.finalCost !== null && <div className="text-base font-extrabold tabular-nums">{formatCurrency(repair.finalCost)}</div>}
                            </>
                          );
                        })()}
                        {entry.type === "payment" && (() => {
                          const payment = entry.data;
                          const writeOff = payment.kind === "WRITE_OFF";
                          return (
                            <>
                              <div className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", writeOff ? "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" : "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300", payment.voidedAt && "opacity-60")}>
                                {writeOff ? <HandCoins className="h-5 w-5" /> : <Banknote className="h-5 w-5" />}
                              </div>
                              <div className={cn("min-w-0 flex-1", payment.voidedAt && "opacity-70")}>
                                <div className="flex flex-wrap items-center gap-2 font-bold">
                                  <span>{writeOff ? t("debts.writtenOff") : t("customers.paymentReceived")}</span>
                                  {payment.voidedAt && <span className="rounded-full border px-2 py-0.5 text-xs font-semibold">{t("debts.voided")}</span>}
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                  <span>{dates.time(date)}</span>
                                  {payment.cashier?.name && <span>· {t("customers.recordedBy")}: {payment.cashier.name}</span>}
                                  {payment.notes && <span>· {writeOff ? t("debts.reason") : t("customers.paymentNotes")}: {payment.notes}</span>}
                                </div>
                                {payment.voidedAt && (
                                  <p className="mt-1 text-xs text-destructive">
                                    {t("debts.voidedBy", { name: payment.voidedBy?.name ?? "—", date: dates.long(new Date(payment.voidedAt)) })}
                                    {payment.voidReason && ` — ${payment.voidReason}`}
                                  </p>
                                )}
                              </div>
                              <div className={cn("text-base font-extrabold tabular-nums", payment.voidedAt ? "text-muted-foreground line-through" : writeOff ? "text-amber-600" : "text-emerald-600")}>−{formatCurrency(payment.amount)}</div>
                              {isOwner && !payment.voidedAt && (
                                <Button variant="outline" size="icon" className="h-9 w-9" title={t("debts.void")} aria-label={t("debts.void")} onClick={() => setPaymentToVoid({ id: payment.id, amount: payment.amount })}>
                                  <Ban className="h-4 w-4" />
                                </Button>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border bg-card p-5">
          <h2 className="mb-2 text-[15px] font-extrabold">{t("customers.customerDetails")}</h2>
          <InfoRow label={t("customers.phone")} value={customer.phone && <span dir="ltr" className="tabular-nums">{customer.phone}</span>} />
          <InfoRow label={t("customers.email")} value={customer.email} />
          <InfoRow label={t("customers.address")} value={customer.address} />
          <InfoRow label={t("customers.creditLimit")} value={limit === null ? t("customers.noCreditLimit") : formatCurrency(limit)} />
          <InfoRow label={t("customers.r.since")} value={dates.long(new Date(customer.createdAt))} />
          <Button variant="outline" className="mt-3 w-full" onClick={() => setIsCustomerSheetOpen(true)}>
            <Pencil className="me-2 h-4 w-4" /> {t("customers.r.editInfo")}
          </Button>
        </div>
      </div>

      <CustomerSheet 
        isOpen={isCustomerSheetOpen}
        onOpenChange={setIsCustomerSheetOpen}
        customer={customer}
      />
      
      <PaymentSheet
        key={`pay-${customer.balance}`}
        isOpen={isPaymentSheetOpen}
        onOpenChange={setIsPaymentSheetOpen}
        customer={customer}
      />

      <WriteOffSheet
        key={`write-off-${customer.balance}`}
        isOpen={isWriteOffOpen}
        onOpenChange={setIsWriteOffOpen}
        customer={customer}
      />

      <VoidPaymentDialog payment={paymentToVoid} onOpenChange={(open) => { if (!open) setPaymentToVoid(null); }} />
    </div>
  );
}
