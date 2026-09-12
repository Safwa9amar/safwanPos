
"use client";

import { SaleWithItemsAndCustomer } from "@/types";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "../ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { useCurrency } from "@/hooks/use-currency";
import { roundMoney } from "@/lib/money";
import { Separator } from "../ui/separator";
import { format } from "date-fns";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "../ui/table";
import { Badge } from "../ui/badge";
import { Printer } from "lucide-react";
import { ScrollArea } from "../ui/scroll-area";
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import { cairoFont } from '@/lib/cairo-font';
import type { UserOptions } from 'jspdf-autotable';

/**
 * `jspdf-autotable` bolts itself onto the jsPDF prototype, so the plugin's
 * members have to be declared. It reports the bottom of the last table it drew
 * as `doc.lastAutoTable` in v3 and as `doc.autoTable.previous` in v2; both are
 * typed optional so the caller can fall back rather than crash.
 */
interface jsPDFWithAutoTable extends jsPDF {
  autoTable: ((options: UserOptions) => jsPDF) & {
    previous?: { finalY: number };
  };
  lastAutoTable?: { finalY: number };
}

interface SaleDetailDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    sale: SaleWithItemsAndCustomer | null;
}

export function SaleDetailDialog({ isOpen, onOpenChange, sale }: SaleDetailDialogProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();

  const handlePrint = () => {
    if (!sale) return;
    // `totalAmount` is the pre-discount subtotal; the sale-level discount lives
    // in its own column. Everything the customer sees must be net of it.
    const netTotal = roundMoney(sale.totalAmount - sale.discount);
    const doc = new jsPDF() as jsPDFWithAutoTable;
    
    doc.addFileToVFS('Cairo-Regular-normal.ttf', cairoFont);
    doc.addFont('Cairo-Regular-normal.ttf', 'Cairo-Regular', 'normal');
    doc.setFont('Cairo-Regular');

    doc.setFontSize(18);
    doc.text(`${t('history.saleDetailTitle')} #${sale.id.substring(0,8)}`, 14, 22);
    doc.setFontSize(11);
    doc.setTextColor(100);
    doc.text(format(new Date(sale.saleDate), "PPPP p"), 14, 29);
    
    const tableColumn = [t('po.item'), t('po.quantity'), t('inventory.price'), t('po.total')];
    const tableRows = sale.items.map(item => [
        item.product.name,
        `${item.quantity} ${item.product.unit !== 'EACH' ? `(${item.product.unit})` : ''}`,
        formatCurrency(item.price),
        formatCurrency(item.price * item.quantity)
    ]);

    doc.autoTable({
        head: [tableColumn],
        body: tableRows,
        startY: 50,
        styles: { font: 'Cairo-Regular', fontStyle: 'normal' },
    });
    
    const finalY = doc.lastAutoTable?.finalY ?? doc.autoTable.previous?.finalY ?? 50;
    if (sale.discount > 0) {
        doc.text(`${t('pos.subtotal')}: ${formatCurrency(sale.totalAmount)}`, 14, finalY + 10);
        doc.text(`${t('receipt.discount')}: -${formatCurrency(sale.discount)}`, 14, finalY + 20);
        doc.text(`${t('pos.total')}: ${formatCurrency(netTotal)}`, 14, finalY + 30);
        doc.text(`${t('pos.amountPaid')}: ${formatCurrency(sale.amountPaid)}`, 14, finalY + 40);
    } else {
        doc.text(`${t('pos.total')}: ${formatCurrency(netTotal)}`, 14, finalY + 10);
        doc.text(`${t('pos.amountPaid')}: ${formatCurrency(sale.amountPaid)}`, 14, finalY + 20);
    }

    doc.save(`Sale-${sale.id.substring(0,8)}.pdf`);
  };

  if (!sale) return null;

  const netTotal = roundMoney(sale.totalAmount - sale.discount);
  const balanceDue = roundMoney(netTotal - sale.amountPaid);
  
  const getStatusVariant = (status: string) => {
    switch (status) {
      case 'CREDIT': return 'destructive';
      case 'CARD': return 'secondary';
      case 'CASH':
      default:
        return 'outline';
    }
  };
  
  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('history.saleDetailTitle')} #{sale.id.substring(0,8)}</DialogTitle>
          <DialogDescription>
            {format(new Date(sale.saleDate), "PPPP p")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
            <div className="flex items-center gap-4 text-sm">
                <div><span className="font-semibold">{t('history.customer')}:</span> {sale.customer?.name || t('history.walkInCustomer')}</div>
                <div className="flex items-center gap-2">
                    <span className="font-semibold">{t('history.paymentType')}:</span> <Badge variant={getStatusVariant(sale.paymentType)}>{sale.paymentType}</Badge>
                </div>
            </div>
            <Separator />
            <ScrollArea className="h-[400px]">
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{t('po.item')}</TableHead>
                            <TableHead className="text-center">{t('po.quantity')}</TableHead>
                            <TableHead className="text-right">{t('inventory.price')}</TableHead>
                            <TableHead className="text-right">{t('po.total')}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {sale.items.map(item => (
                            <TableRow key={item.id}>
                                <TableCell>{item.product.name}</TableCell>
                                <TableCell className="text-center">{item.quantity} {item.product.unit !== 'EACH' && `(${item.product.unit})`}</TableCell>
                                <TableCell className="text-right">{formatCurrency(item.price)}</TableCell>
                                <TableCell className="text-right">{formatCurrency(item.price * item.quantity)}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </ScrollArea>
            <Separator />
            <Table>
                <TableFooter>
                    {sale.discount > 0 && (
                        <>
                            <TableRow>
                                <TableCell colSpan={3} className="text-right font-semibold">{t('pos.subtotal')}</TableCell>
                                <TableCell className="text-right font-semibold">{formatCurrency(sale.totalAmount)}</TableCell>
                            </TableRow>
                            <TableRow>
                                <TableCell colSpan={3} className="text-right font-semibold">{t('receipt.discount')}</TableCell>
                                <TableCell className="text-right font-semibold">-{formatCurrency(sale.discount)}</TableCell>
                            </TableRow>
                        </>
                    )}
                    <TableRow>
                        <TableCell colSpan={3} className="text-right font-bold text-lg">{t('pos.total')}</TableCell>
                        <TableCell className="text-right font-bold text-lg">{formatCurrency(netTotal)}</TableCell>
                    </TableRow>
                        <TableRow>
                        <TableCell colSpan={3} className="text-right font-semibold">{t('pos.amountPaid')}</TableCell>
                        <TableCell className="text-right font-semibold">{formatCurrency(sale.amountPaid)}</TableCell>
                    </TableRow>
                        <TableRow>
                        <TableCell colSpan={3} className="text-right font-semibold">{t('customers.balance')}</TableCell>
                        <TableCell className="text-right font-semibold">{formatCurrency(balanceDue)}</TableCell>
                    </TableRow>
                </TableFooter>
            </Table>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t('history.close')}
          </Button>
          <Button type="button" onClick={handlePrint}>
              <Printer className="mr-2 h-4 w-4" />
              {t('receipt.printButton')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
