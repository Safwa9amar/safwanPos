
"use client";

import { useState } from 'react';
import type { PurchaseOrder, PurchaseOrderItem, SupplierCredit, SupplierPayment } from "@/lib/blink/types/suppliers";
import { useTranslation } from "react-i18next";
import { useToast } from "@/hooks/use-toast";
import { Button } from '../ui/button';
import { useCurrency } from '@/hooks/use-currency';
import { Truck, HandCoins, Banknote, ReceiptText, Printer, MoreVertical, Pencil, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { balancesAfter, orderCharged } from '@/lib/offline/supplier-data';
import { useDates } from './supplier-ui';
import { ReceiveStockDialog } from './receive-stock-dialog';
import { format } from 'date-fns';
import { loadPrintSettings, printDocument, sheetPaperFor } from '@/lib/print';
import { purchaseOrderBody } from '@/lib/print/templates/purchase-order';
import type { TFn } from '@/lib/print/templates/types';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '../ui/dropdown-menu';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ui/alert-dialog';
import { failureText } from '@/components/suppliers/failure-text';
import { useSupplierOps } from '@/hooks/use-supplier-ops';
import { useRouter } from 'next/navigation';
import { shortId } from '@/lib/short-id';
import { useDeepLink } from '@/hooks/use-deep-link';

export type PurchaseOrderItemWithProduct = PurchaseOrderItem;
export type PurchaseOrderWithItems = PurchaseOrder;

export type HistoryEntry = 
    | { type: 'purchase', date: Date, data: PurchaseOrderWithItems }
    | { type: 'payment', date: Date, data: SupplierPayment }
    | { type: 'credit', date: Date, data: SupplierCredit };


interface PurchaseOrderListProps {
    purchaseOrders: HistoryEntry[];
    onEditPayment: (payment: SupplierPayment) => void;
    onEditCredit: (credit: SupplierCredit) => void;
    /** Today's balance: with it each row shows the balance right after it. Omit when the list is filtered. */
    balance?: number;
}

/** What an entry did to the balance: an order charges what it received, a payment lowers it, a credit adds to it. */
const effectOf = (e: HistoryEntry) => (e.type === 'purchase' ? orderCharged(e.data) : e.type === 'payment' ? -e.data.amount : e.data.amount);

export function PurchaseOrderList({ purchaseOrders, onEditPayment, onEditCredit, balance }: PurchaseOrderListProps) {
    const dates = useDates();
    const { t, i18n } = useTranslation();
    const router = useRouter();
    const { toast } = useToast();
    const ops = useSupplierOps();
    // /suppliers/<id>?po=<id>: scroll to that purchase order and highlight it
    const [flashPo, setFlashPo] = useState<string | null>(null);
    useDeepLink('po', (id) => {
        setFlashPo(id);
        setTimeout(() => document.getElementById(`po-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
        setTimeout(() => setFlashPo(null), 3000);
    });

    const { formatCurrency } = useCurrency();
    const [receivingOrder, setReceivingOrder] = useState<PurchaseOrderWithItems | null>(null);
    const [isAlertOpen, setIsAlertOpen] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [selectedPo, setSelectedPo] = useState<PurchaseOrderWithItems | null>(null);
    
    /** Prints one purchase order as an A4/A5 sheet through the shared pipeline. */
    const handlePrint = (po: PurchaseOrderWithItems) => {
      const settings = loadPrintSettings();
      const day = (d: Date | string) => format(new Date(d), 'PPP');
      printDocument({
        body: purchaseOrderBody({
          t: t as unknown as TFn,
          shop: null,
          showLogo: settings.showLogo,
          orderNo: shortId(po.id),
          orderDate: day(po.orderDate),
          expectedDate: po.expectedDeliveryDate ? day(po.expectedDeliveryDate) : null,
          status: t(`po.statuses.${po.status}` as any),
          notes: po.notes,
          items: po.items.map((i) => ({
            name: i.product.name,
            quantity: String(i.quantity),
            cost: formatCurrency(i.costPrice),
            total: formatCurrency(i.costPrice * i.quantity),
          })),
          totalCost: formatCurrency(po.totalCost),
        }),
        paper: sheetPaperFor(settings.paper),
        lang: i18n.language,
        title: `${t('po.order')} #${shortId(po.id)}`,
      }).catch((e) => console.error('Failed to print the purchase order:', e));
    };


    const handleDeleteClick = (po: PurchaseOrderWithItems) => {
        setSelectedPo(po);
        setIsAlertOpen(true);
    };

    const handleConfirmDelete = async () => {
        if (!selectedPo) return;

        setIsDeleting(true);
        const result = ops ? await ops.deletePurchaseOrder(selectedPo.id) : ({ success: false, code: 'not_ready' } as never);
        setIsDeleting(false);

        if (result.success) {
            toast({ title: t('suppliers.local.toast.poDeleted') });
        } else {
            toast({ variant: 'destructive', title: t('suppliers.local.toast.poFailed'), description: failureText(t as never, result) });
        }
        setIsAlertOpen(false);
    };

    if (purchaseOrders.length === 0) {
        return <p className="text-muted-foreground">{t('suppliers.noPurchaseOrders')}</p>;
    }

    const statusTone: Record<string, string> = {
        COMPLETED: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
        CANCELLED: 'bg-muted text-muted-foreground line-through',
        PARTIALLY_RECEIVED: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
        PENDING: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    };

    const icon = (type: HistoryEntry['type']) =>
        type === 'purchase' ? { el: <ReceiptText className="h-5 w-5" />, tone: 'bg-primary/10 text-primary' }
        : type === 'payment' ? { el: <Banknote className="h-5 w-5" />, tone: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' }
        : { el: <HandCoins className="h-5 w-5" />, tone: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' };

    const getTypeTitle = (entry: HistoryEntry) => {
        switch (entry.type) {
            case 'purchase': return `${t('po.order')} #${shortId(entry.data.id)}`;
            case 'payment': return t('suppliers.paymentMade');
            case 'credit': return t('suppliers.creditAdjustment');
            default: return 'Transaction';
        }
    }

    const after = balance === undefined ? null : balancesAfter(balance, purchaseOrders.map(effectOf));
    const dayKey = (d: Date) => new Date(d).toDateString();

    return (
        <div>
            {purchaseOrders.map((entry, index) => {
                const date = new Date(entry.date);
                const firstOfDay = index === 0 || dayKey(purchaseOrders[index - 1].date) !== dayKey(entry.date);
                const { el, tone } = icon(entry.type);
                const note = entry.type === 'payment' ? entry.data.notes : entry.type === 'credit' ? entry.data.reason : null;
                const canReceive = entry.type === 'purchase' && (entry.data.status === 'PENDING' || entry.data.status === 'PARTIALLY_RECEIVED');
                return (
                <div key={`${entry.type}-${entry.data.id}`}>
                    {firstOfDay && <div className={cn('mb-1 text-xs font-bold text-muted-foreground', index > 0 && 'mt-5')}>{dates.long(date)}</div>}
                    <div
                        id={entry.type === 'purchase' ? `po-${entry.data.id}` : undefined}
                        className={cn('flex flex-wrap items-center gap-3 rounded-xl py-3', !firstOfDay && 'border-t', entry.type === 'purchase' && entry.data.id === flashPo && 'px-2 ring-2 ring-primary')}
                    >
                        <div className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', tone)}>{el}</div>
                        <div className="min-w-0 flex-1">
                            <div className="truncate font-bold">{getTypeTitle(entry)}</div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                                <span>{dates.time(date)}</span>
                                {entry.type === 'purchase' && <span>· {t('suppliers.r.items', { count: entry.data.items.length })}</span>}
                                {entry.type === 'purchase' && <span className={cn('rounded-full px-2 py-0.5 font-semibold', statusTone[entry.data.status])}>{t(`po.statuses.${entry.data.status}`)}</span>}
                                {note && <span className="truncate">· {note}</span>}
                            </div>
                        </div>
                        <div className="text-end">
                            {entry.type === 'purchase' && <div className={cn('text-base font-extrabold tabular-nums', entry.data.status === 'CANCELLED' && 'text-muted-foreground line-through')}>{formatCurrency(entry.data.totalCost)}</div>}
                            {entry.type === 'payment' && <div className="text-base font-extrabold tabular-nums text-emerald-600">−{formatCurrency(entry.data.amount)}</div>}
                            {entry.type === 'credit' && <div className="text-base font-extrabold tabular-nums text-amber-600">{entry.data.amount < 0 ? '−' : '+'}{formatCurrency(Math.abs(entry.data.amount))}</div>}
                            {after && <div className="text-xs text-muted-foreground tabular-nums">{t('suppliers.r.balanceAfter', { amount: formatCurrency(after[index]) })}</div>}
                        </div>
                        {canReceive && entry.type === 'purchase' && (
                            <Button size="sm" className="no-print" onClick={() => setReceivingOrder(entry.data)}>
                                <Truck className="me-2 h-4 w-4" />
                                {t('po.receiveStock')}
                            </Button>
                        )}
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="icon" className="h-9 w-9 no-print">
                                    <span className="sr-only">{t('actions.actions')}</span>
                                    <MoreVertical className="h-4 w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                {entry.type === 'purchase' && (
                                    <>
                                        <DropdownMenuItem onSelect={() => handlePrint(entry.data)}>
                                            <Printer className="me-2 h-4 w-4" /> {t('actions.print')}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                            onSelect={() => handleDeleteClick(entry.data)}
                                            disabled={entry.data.status !== 'PENDING'}
                                            className="text-destructive"
                                        >
                                            <Trash2 className="me-2 h-4 w-4" /> {t('actions.delete')}
                                        </DropdownMenuItem>
                                    </>
                                )}
                                {entry.type === 'payment' && (
                                    <DropdownMenuItem onSelect={() => onEditPayment(entry.data)}>
                                        <Pencil className="me-2 h-4 w-4"/> {t('actions.edit')}
                                    </DropdownMenuItem>
                                )}
                                {entry.type === 'credit' && (
                                    <DropdownMenuItem onSelect={() => onEditCredit(entry.data)}>
                                        <Pencil className="me-2 h-4 w-4"/> {t('actions.edit')}
                                    </DropdownMenuItem>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
                );
            })}

            <ReceiveStockDialog
                isOpen={!!receivingOrder}
                onOpenChange={(isOpen) => !isOpen && setReceivingOrder(null)}
                purchaseOrder={receivingOrder}
            />

            <AlertDialog open={isAlertOpen} onOpenChange={setIsAlertOpen}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t('po.deleteConfirmTitle')}</AlertDialogTitle>
                        <AlertDialogDescription>{t('po.deleteConfirmDescription', {id: shortId(selectedPo?.id)})}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isDeleting}>{t('pos.cancelButton')}</AlertDialogCancel>
                        <AlertDialogAction onClick={handleConfirmDelete} disabled={isDeleting} className="bg-destructive hover:bg-destructive/90">
                             {isDeleting ? t('inventory.saving') : t('actions.delete')}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
