
"use client";

import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Pencil, DollarSign, Receipt, Ban, HandCoins, CalendarClock, Wrench } from "lucide-react";
import Link from "next/link";
import { formatTicket, repairCreditAsCharge } from "@/lib/repairs";
import { NeedsInternetNote } from "@/components/offline/needs-internet-note";
import { useIsOffline } from "@/hooks/use-is-offline";
import { useTranslation } from "@/hooks/use-translation";
import { CustomerSheet } from "./customer-sheet";
import type { CustomerWithDetails } from "@/lib/blink/types/customers";
import { Separator } from "../ui/separator";
import { useCurrency } from "@/hooks/use-currency";
import { roundMoney } from "@/lib/money";
import { Badge } from "../ui/badge";
import { PaymentSheet } from "./payment-sheet";
import { useDeepLink } from "@/hooks/use-deep-link";
import { cn } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "../ui/scroll-area";
import { format } from "date-fns";
import { useAuth } from "@/context/auth-context";
import { ageCustomerDebt } from "@/lib/debt-aging";
import { ReminderMenu } from "../debts/reminder-menu";
import { WriteOffSheet } from "./write-off-sheet";
import { VoidPaymentDialog } from "./void-payment-dialog";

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
  // Old ADMIN + PHONE_REPAIR gate = owner / manager / repair (blink-server enforces it too).
  const isOwner = user?.posRole === 'owner' || user?.posRole === 'manager' || user?.posRole === 'repair';
  const [isCustomerSheetOpen, setIsCustomerSheetOpen] = useState(false);
  const [isPaymentSheetOpen, setIsPaymentSheetOpen] = useState(false);
  const [isWriteOffOpen, setIsWriteOffOpen] = useState(false);
  // Search palette "Record payment" (/customers/<id>?pay=1)
  useDeepLink("pay", () => setIsPaymentSheetOpen(true));
  const [paymentToVoid, setPaymentToVoid] = useState<{ id: string; amount: number } | null>(null);

  const getStatusVariant = (status: string) => {
    switch (status) {
      case 'CREDIT': return 'destructive';
      case 'CARD': return 'secondary';
      case 'CASH':
      default:
        return 'outline';
    }
  };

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

  return (
    <div className="p-4 md:p-6 grid gap-6 md:grid-cols-3">
      {/* Left Column */}
      <div className="md:col-span-1 space-y-6">
        <Card>
          <CardHeader>
            <div className="flex justify-between items-start">
              <div>
                <CardTitle className="text-2xl">{customer.name}</CardTitle>
                <CardDescription>{t('customers.customerDetails')}</CardDescription>
              </div>
              <Button variant="outline" size="icon" onClick={() => setIsCustomerSheetOpen(true)}>
                <Pencil className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
              <div><span className="font-semibold">{t('customers.phone')}: </span>{customer.phone || 'N/A'}</div>
              <div><span className="font-semibold">{t('customers.email')}: </span>{customer.email || 'N/A'}</div>
              <div><span className="font-semibold">{t('customers.address')}: </span>{customer.address || 'N/A'}</div>
          </CardContent>
        </Card>
        
        <Card>
            <CardHeader>
                <CardTitle>{t('customers.balance')}</CardTitle>
            </CardHeader>
            <CardContent>
                <p className={cn(
                    "text-4xl font-bold",
                    customer.balance > 0 ? "text-destructive" : "text-green-600"
                )}>{formatCurrency(customer.balance)}</p>
                <p className="text-xs text-muted-foreground">
                    {customer.balance > 0 ? t('customers.amountDue') : t('customers.paidInFull')}
                </p>
                {aging.overdueAmount > 0 && (
                    <p className="text-sm font-medium text-destructive mt-2">
                        {t('debts.overdueAmount', { amount: formatCurrency(aging.overdueAmount) })}
                    </p>
                )}
                {/* A null limit means no ceiling; 0 means no credit at all, so
                    the two must read differently. */}
                <p className="text-sm mt-3">
                    <span className="font-semibold">{t('customers.creditLimit')}: </span>
                    {customer.creditLimit === null
                        ? t('customers.noCreditLimit')
                        : formatCurrency(customer.creditLimit)}
                </p>
                {customer.creditLimit !== null && (
                    <p className="text-xs text-muted-foreground">
                        {t('customers.creditRemaining', {
                            amount: formatCurrency(Math.max(0, roundMoney(customer.creditLimit - customer.balance))),
                        })}
                    </p>
                )}
            </CardContent>
            <CardFooter className="flex flex-col gap-2">
                 <Button className="w-full" onClick={() => setIsPaymentSheetOpen(true)}>
                    <DollarSign className="me-2 h-4 w-4" />
                    {t('customers.addPayment')}
                </Button>
                {customer.balance > 0 && (
                    <div className="flex w-full gap-2 [&>*]:flex-1">
                        <ReminderMenu customer={customer} shopName={shopName} size="default" />
                        {isOwner && (
                            <Button variant="outline" onClick={() => setIsWriteOffOpen(true)}>
                                <HandCoins className="me-2 h-4 w-4" />
                                {t('debts.writeOff')}
                            </Button>
                        )}
                    </div>
                )}
                {customer.lastRemindedAt && (
                    <p className="text-xs text-muted-foreground self-start">
                        {t('debts.lastReminded')}: {format(new Date(customer.lastRemindedAt), "PPP")}
                    </p>
                )}
            </CardFooter>
        </Card>
      </div>

      {/* Right Column */}
      <div className="md:col-span-2">
         <Card className="h-full">
            <CardHeader>
                <CardTitle>{t('customers.transactionHistory')}</CardTitle>
            </CardHeader>
            <CardContent>
                <ScrollArea className="h-[60vh]">
                <div className="space-y-4">
                    {sortedHistory.length === 0 ? (
                        <p className="text-muted-foreground text-center py-8">{t('customers.noTransactions')}</p>
                    ) : sortedHistory.map((entry, index) => (
                        <Card key={index}>
                           {entry.type === 'sale' && (
                                <>
                                <CardHeader>
                                    <div className="flex justify-between items-center">
                                        <CardTitle className="text-lg flex items-center gap-2">
                                            <Receipt /> {t('customers.sale')} <bdi>#{entry.data.receiptNo}</bdi>
                                        </CardTitle>
                                        <div className="flex items-center gap-2">
                                            {entry.data.cancelledAt && (
                                                <Badge variant="outline" className="border-destructive text-destructive">{t('history.cancelled')}</Badge>
                                            )}
                                            <Badge variant={getStatusVariant(entry.data.paymentType)}>{entry.data.paymentType}</Badge>
                                        </div>
                                    </div>
                                    <CardDescription>{format(new Date(entry.date), "PPP p")}</CardDescription>
                                    {(() => {
                                        const unpaid = unpaidBySale.get(entry.data.id);
                                        if (!unpaid) return null;
                                        return (
                                            <p className={cn(
                                                "text-sm flex items-center gap-1 pt-1",
                                                unpaid.overdue ? "text-destructive font-medium" : "text-muted-foreground"
                                            )}>
                                                <CalendarClock className="h-4 w-4" />
                                                {t('debts.unpaidDue', {
                                                    amount: formatCurrency(unpaid.amount),
                                                    date: format(unpaid.dueDate, "PPP"),
                                                })}
                                                {unpaid.overdue && ` · ${t('debts.overdue')}`}
                                            </p>
                                        );
                                    })()}
                                </CardHeader>
                                <CardContent>
                                    <div className="space-y-1 text-sm">
                                        {entry.data.items.map(item => (
                                            <div key={item.id} className="flex justify-between">
                                                <span>{item.product.name} (x{item.quantity})</span>
                                                <span>{formatCurrency(item.price * item.quantity)}</span>
                                            </div>
                                        ))}
                                    </div>
                                </CardContent>
                                <CardFooter className="flex flex-col items-end gap-1">
                                    {entry.data.discount > 0 && (
                                        <div className="text-sm text-muted-foreground">
                                            {t('receipt.discount')}: -{formatCurrency(entry.data.discount)}
                                        </div>
                                    )}
                                    {/*
                                      * `totalAmount` is stored BEFORE the discount, so showing it
                                      * raw overstated every discounted sale on this page and
                                      * disagreed with the customer's actual balance.
                                      */}
                                    <div className={cn("font-bold text-lg", entry.data.cancelledAt && "line-through text-muted-foreground")}>
                                        {t('pos.total')}: {formatCurrency(roundMoney(entry.data.totalAmount - entry.data.discount))}
                                    </div>
                                </CardFooter>
                                </>
                           )}
                           {entry.type === 'repair' && (() => {
                                const unpaid = unpaidBySale.get(entry.data.id);
                                return (
                                <CardHeader>
                                    <div className="flex justify-between items-center gap-2">
                                        <CardTitle className="text-lg flex items-center gap-2">
                                            <Wrench />
                                            {offline ? (
                                                <span title={t('sync.needsInternet.repair')}>
                                                    {t('repairs.repair')} {formatTicket(entry.data.ticketNumber)}
                                                </span>
                                            ) : (
                                                <Link href={`/repairs/${entry.data.id}`} className="hover:underline">
                                                    {t('repairs.repair')} {formatTicket(entry.data.ticketNumber)}
                                                </Link>
                                            )}
                                        </CardTitle>
                                        <Badge variant="outline">{t(`repairs.statuses.${entry.data.status}`)}</Badge>
                                    </div>
                                    <CardDescription>{entry.data.deviceModel} · {format(new Date(entry.date), "PPP p")}</CardDescription>
                                    {offline && <NeedsInternetNote messageKey="sync.needsInternet.repair" />}
                                    {entry.data.finalCost !== null && (
                                        <p className="text-sm pt-1">
                                            {t('pos.total')}: <span className="font-semibold">{formatCurrency(entry.data.finalCost)}</span>
                                            {entry.data.creditAmount > 0 && (
                                                <> · {t('repairs.leftOnAccount')}: <span className="font-semibold">{formatCurrency(entry.data.creditAmount)}</span></>
                                            )}
                                        </p>
                                    )}
                                    {unpaid && (
                                        <p className={cn("text-sm flex items-center gap-1 pt-1", unpaid.overdue ? "text-destructive font-medium" : "text-muted-foreground")}>
                                            <CalendarClock className="h-4 w-4" />
                                            {t('debts.unpaidDue', { amount: formatCurrency(unpaid.amount), date: format(unpaid.dueDate, "PPP") })}
                                            {unpaid.overdue && ` · ${t('debts.overdue')}`}
                                        </p>
                                    )}
                                </CardHeader>
                                );
                           })()}
                           {entry.type === 'payment' && (
                                <CardHeader className={cn(entry.data.voidedAt && "opacity-60")}>
                                    <div className="flex justify-between items-center gap-2">
                                        <CardTitle className="text-lg flex items-center gap-2">
                                            {entry.data.kind === 'WRITE_OFF'
                                                ? <><HandCoins /> {t('debts.writtenOff')}</>
                                                : <><DollarSign /> {t('customers.paymentReceived')}</>}
                                            {entry.data.voidedAt && <Badge variant="outline">{t('debts.voided')}</Badge>}
                                        </CardTitle>
                                        <div className="flex items-center gap-2">
                                            <span className={cn(
                                                "font-bold text-lg",
                                                entry.data.voidedAt ? "line-through text-muted-foreground" : entry.data.kind === 'WRITE_OFF' ? "text-amber-600" : "text-green-600"
                                            )}>{formatCurrency(entry.data.amount)}</span>
                                            {isOwner && !entry.data.voidedAt && (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    title={t('debts.void')}
                                                    aria-label={t('debts.void')}
                                                    onClick={() => setPaymentToVoid({ id: entry.data.id, amount: entry.data.amount })}
                                                >
                                                    <Ban className="h-4 w-4" />
                                                </Button>
                                            )}
                                        </div>
                                    </div>
                                    <CardDescription>{format(new Date(entry.date), "PPP p")}</CardDescription>
                                     {entry.data.cashier?.name && (
                                        <p className="text-sm text-muted-foreground pt-2">
                                            {t('customers.recordedBy')}: {entry.data.cashier.name}
                                        </p>
                                     )}
                                     {entry.data.notes && <p className="text-sm text-muted-foreground pt-2">{entry.data.kind === 'WRITE_OFF' ? t('debts.reason') : t('customers.paymentNotes')}: {entry.data.notes}</p>}
                                     {entry.data.voidedAt && (
                                        <p className="text-sm text-destructive pt-2">
                                            {t('debts.voidedBy', {
                                                name: entry.data.voidedBy?.name ?? '—',
                                                date: format(new Date(entry.data.voidedAt), "PPP"),
                                            })}
                                            {entry.data.voidReason && ` — ${entry.data.voidReason}`}
                                        </p>
                                     )}
                                </CardHeader>
                           )}
                        </Card>
                    ))}
                </div>
                </ScrollArea>
            </CardContent>
         </Card>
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
