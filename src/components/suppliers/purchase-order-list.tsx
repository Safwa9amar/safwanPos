
"use client";

import { useState } from 'react';
import type { PurchaseOrder, PurchaseOrderItem, SupplierCredit, SupplierPayment } from "@/lib/blink/types/suppliers";
import { useTranslation } from "react-i18next";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../ui/card";
import { Badge } from "../ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Button } from '../ui/button';
import { useCurrency } from '@/hooks/use-currency';
import { Truck, HandCoins, DollarSign, Printer, MoreVertical, Pencil, Trash2 } from 'lucide-react';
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
}

export function PurchaseOrderList({ purchaseOrders, onEditPayment, onEditCredit }: PurchaseOrderListProps) {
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

    const getStatusVariant = (status: string) => {
        switch (status) {
            case 'COMPLETED': return 'default';
            case 'CANCELLED': return 'destructive';
            case 'PARTIALLY_RECEIVED': return 'secondary';
            case 'PENDING':
            default:
                return 'outline';
        }
    };
    
    const getTypeIcon = (type: string) => {
        switch (type) {
            case 'purchase': return <Truck className="h-5 w-5" />;
            case 'payment': return <DollarSign className="h-5 w-5 text-green-600" />;
            case 'credit': return <HandCoins className="h-5 w-5 text-red-600" />;
            default: return null;
        }
    }
    
    const getTypeTitle = (entry: HistoryEntry) => {
        switch (entry.type) {
            case 'purchase': return `${t('po.order')} #${shortId(entry.data.id)}`;
            case 'payment': return t('suppliers.paymentMade');
            case 'credit': return t('suppliers.creditAdjustment');
            default: return 'Transaction';
        }
    }

    return (
        <div className="space-y-4">
            {purchaseOrders.map((entry, index) => (
                <Card key={index} id={entry.type === 'purchase' ? `po-${entry.data.id}` : undefined} className={entry.type === 'purchase' && entry.data.id === flashPo ? 'ring-2 ring-primary' : undefined}>
                    <CardHeader>
                        <div className="flex justify-between items-start">
                            <div className="flex items-center gap-3">
                                {getTypeIcon(entry.type)}
                                <div>
                                    <CardTitle className="text-lg">{getTypeTitle(entry)}</CardTitle>
                                    <CardDescription>
                                        {format(new Date(entry.date), "PPP p")}
                                    </CardDescription>
                                </div>
                            </div>
                           <div className="flex items-center gap-2">
                               {entry.type === 'purchase' && <Badge variant={getStatusVariant(entry.data.status)}>{t(`po.statuses.${entry.data.status}`)}</Badge>}
                               {entry.type === 'payment' && <span className="font-bold text-lg text-green-600">-{formatCurrency(entry.data.amount)}</span>}
                               {entry.type === 'credit' && <span className="font-bold text-lg text-red-600">+{formatCurrency(entry.data.amount)}</span>}
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button variant="ghost" size="icon" className="h-8 w-8 no-print">
                                            <MoreVertical className="h-4 w-4" />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent>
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
                    </CardHeader>
                    {entry.type === 'purchase' && entry.data.status !== 'CANCELLED' && (
                         <CardContent>
                            <p className="font-semibold text-end">{t('po.totalCost')}: {formatCurrency(entry.data.totalCost)}</p>
                        </CardContent>
                    )}
                    {entry.type === 'purchase' && (entry.data.status === 'PENDING' || entry.data.status === 'PARTIALLY_RECEIVED') && (
                        <CardFooter className="no-print">
                            <Button className="w-full" onClick={() => setReceivingOrder(entry.data)}>
                                <Truck className="me-2 h-4 w-4" />
                                {t('po.receiveStock')}
                            </Button>
                        </CardFooter>
                    )}
                    {(entry.type === 'payment' || entry.type === 'credit') && ((entry.data as SupplierPayment).notes || (entry.data as SupplierCredit).reason) && (
                         <CardContent>
                             <p className="text-sm text-muted-foreground pt-2">{t('suppliers.paymentNotes')}: {(entry.data as SupplierPayment).notes || (entry.data as SupplierCredit).reason}</p>
                        </CardContent>
                    )}
                </Card>
            ))}
            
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
