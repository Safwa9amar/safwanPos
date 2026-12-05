
"use client";

import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PurchaseOrderWithItems } from './purchase-order-list';
import { failureText } from '@/components/suppliers/failure-text';
import { useSupplierOps } from '@/hooks/use-supplier-ops';
import { shortId } from '@/lib/short-id';

interface ReceiveStockDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  purchaseOrder: PurchaseOrderWithItems | null;
}

type ReceivedItem = {
  purchaseOrderItemId: string;
  ordered: number;
  alreadyReceived: number;
  receivedNow: number | string;
  expiry: string;
};

export function ReceiveStockDialog({ isOpen, onOpenChange, purchaseOrder }: ReceiveStockDialogProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const ops = useSupplierOps();
  const [receivedItems, setReceivedItems] = useState<ReceivedItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (purchaseOrder) {
      setReceivedItems(purchaseOrder.items.map(item => ({
        purchaseOrderItemId: item.id,
        ordered: item.quantity,
        alreadyReceived: item.receivedQuantity,
        receivedNow: '',
        expiry: '',
      })));
    }
  }, [purchaseOrder]);
  
  const handleReceiveChange = (itemId: string, value: string) => {
    setReceivedItems(prev => prev.map(item => 
        item.purchaseOrderItemId === itemId ? { ...item, receivedNow: value } : item
    ));
  };
  
  const handleExpiryChange = (itemId: string, value: string) => {
    setReceivedItems(prev => prev.map(item =>
        item.purchaseOrderItemId === itemId ? { ...item, expiry: value } : item
    ));
  };

  const handleSave = async () => {
    if (!purchaseOrder) return;

    setIsLoading(true);

    const itemsToReceive = receivedItems
        .map(item => ({
          purchaseOrderItemId: item.purchaseOrderItemId,
          receivedNow: Number(item.receivedNow),
          expiryDate: item.expiry || undefined,
        }))
        .filter(item => !isNaN(item.receivedNow) && item.receivedNow > 0);

    const result = ops
      ? await ops.receivePurchaseOrder(purchaseOrder.id, itemsToReceive.map((i) => ({ itemId: i.purchaseOrderItemId, receivedNow: i.receivedNow, expiryDate: i.expiryDate })))
      : ({ success: false, code: 'not_ready' } as never);

    setIsLoading(false);

    if (result.success) {
        toast({ title: t('po.stockReceived'), description: t('po.stockReceivedDescription') });
        onOpenChange(false);
    } else {
        toast({ variant: 'destructive', title: t('suppliers.local.toast.receiveFailed'), description: failureText(t as never, result) });
    }
  };

  if (!purchaseOrder) return null;

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('po.receiveStockTitle', { id: shortId(purchaseOrder.id) })}</DialogTitle>
          <DialogDescription>{t('po.receiveStockDescription')}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('po.product')}</TableHead>
                <TableHead className="text-center">{t('po.ordered')}</TableHead>
                <TableHead className="text-center">{t('po.received')}</TableHead>
                <TableHead className="w-32 text-center">{t('po.receivingNow')}</TableHead>
                <TableHead className="w-40 text-center">{t('purchases.expiry')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {purchaseOrder.items.map(item => {
                  const receivedItem = receivedItems.find(ri => ri.purchaseOrderItemId === item.id);
                  return (
                    <TableRow key={item.id}>
                        <TableCell>{item.product.name}</TableCell>
                        <TableCell className="text-center">{item.quantity}</TableCell>
                        <TableCell className="text-center">{item.receivedQuantity}</TableCell>
                        <TableCell>
                            <Input
                                type="number"
                                step="any"
                                value={receivedItem?.receivedNow || ''}
                                onChange={e => handleReceiveChange(item.id, e.target.value)}
                                max={item.quantity - item.receivedQuantity}
                                min={0}
                            />
                        </TableCell>
                        <TableCell>
                            <Input
                                type="date"
                                aria-label={t('purchases.expiry')}
                                value={receivedItem?.expiry || ''}
                                onChange={e => handleExpiryChange(item.id, e.target.value)}
                            />
                        </TableCell>
                    </TableRow>
                  );
              })}
            </TableBody>
          </Table>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={isLoading}>
            {t('pos.cancelButton')}
          </Button>
          <Button onClick={handleSave} disabled={isLoading}>
            {isLoading && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t('po.updateStock')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
