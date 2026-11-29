
"use client";

import { SaleHistoryRow } from "./sale-history-types";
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
import { Download, Loader2, Printer } from "lucide-react";
import { ScrollArea } from "../ui/scroll-area";
import { useCallback, useRef, useState } from "react";
import { useReactToPrint } from "react-to-print";
import { applyReceiptPageSize, clearReceiptPageSize, RECEIPT_WIDTH_MM } from "@/lib/receipt-print";
import { Receipt } from "@/components/pos/receipt";

// The till's receipt component owns its sale type (sales domain); a history row carries the same
// fields (items, customer, cashier, store header in `user.companyProfile`).
type ReceiptSale = React.ComponentProps<typeof Receipt>["sale"];


interface SaleDetailDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    sale: SaleHistoryRow | null;
}

export function SaleDetailDialog({ isOpen, onOpenChange, sale }: SaleDetailDialogProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [isExporting, setIsExporting] = useState(false);
  const receiptHostRef = useRef<HTMLDivElement>(null);

  /**
   * The printable node inside the off-screen `<Receipt>`.
   *
   * `Receipt` renders its own `.receipt-paper .printable-area` element and does
   * not forward a ref, so it is found in the DOM. Printing that node — rather
   * than the host wrapper — keeps the wrapper's off-screen transform out of the
   * print clone.
   */
  const getReceiptNode = useCallback(
    () => receiptHostRef.current?.querySelector<HTMLDivElement>('.receipt-paper') ?? null,
    []
  );


  const printReceipt = useReactToPrint({
    documentTitle: `Receipt-${sale ? sale.receiptNo : ''}`,
    onBeforePrint: async () => { applyReceiptPageSize(getReceiptNode()); },
    onAfterPrint: () => clearReceiptPageSize(),
  });

  /**
   * Reprints a past sale as the real 80mm receipt.
   *
   * This used to build an A4 jsPDF and call `doc.save()` — a file download, not
   * a print, and one that omitted the shop's logo, address and tax IDs. It now
   * prints the same `<Receipt>` the POS prints, so a reprint is byte-for-byte
   * the document the customer was handed at the till.
   */
  const handlePrint = () => {
    const node = getReceiptNode();
    if (!node) {
      // Only reachable if <Receipt> stops rendering `.receipt-paper`.
      console.error('Could not find the receipt to print.');
      return;
    }
    printReceipt(() => node);
  };

  /** Downloads an A4 copy of the sale, as a deliberate, separate action. */
  const handleDownloadPdf = async () => {
    if (!sale) return;
    setIsExporting(true);
    try {
      // Loaded on demand: the embedded Arabic font is large and must not sit in
      // the reports bundle for the sake of one optional button.
      const [{ default: jsPDF }, autoTableModule, { cairoFont }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
        import('@/lib/cairo-font'),
      ]);
      const autoTable = autoTableModule.default;

      // `totalAmount` is the pre-discount subtotal; the sale-level discount
      // lives in its own column. Everything the customer sees must be net of it.
      const netTotal = roundMoney(sale.totalAmount - sale.discount);
      const companyProfile = sale.user?.companyProfile;

      const doc = new jsPDF();
      doc.addFileToVFS('Cairo-Regular-normal.ttf', cairoFont);
      doc.addFont('Cairo-Regular-normal.ttf', 'Cairo-Regular', 'normal');
      doc.setFont('Cairo-Regular');

      let currentY = 22;
      doc.setFontSize(16);
      doc.text(companyProfile?.name || 'SafwanPOS', 14, currentY);
      currentY += 7;

      doc.setFontSize(9);
      doc.setTextColor(100);
      const headerLines = [
        companyProfile?.address,
        [companyProfile?.phone && `${t('receipt.tel')}: ${companyProfile.phone}`,
         companyProfile?.email && `${t('receipt.email')}: ${companyProfile.email}`]
          .filter(Boolean).join('   ') || null,
        [companyProfile?.taxId1Label && companyProfile?.taxId1Value && `${companyProfile.taxId1Label}: ${companyProfile.taxId1Value}`,
         companyProfile?.taxId2Label && companyProfile?.taxId2Value && `${companyProfile.taxId2Label}: ${companyProfile.taxId2Value}`]
          .filter(Boolean).join('   ') || null,
      ].filter((line): line is string => Boolean(line));
      for (const line of headerLines) {
        doc.text(line, 14, currentY);
        currentY += 5;
      }

      currentY += 5;
      doc.setFontSize(14);
      doc.setTextColor(0);
      doc.text(`${t('history.saleDetailTitle')} #${sale.receiptNo}`, 14, currentY);
      currentY += 7;

      doc.setFontSize(10);
      doc.setTextColor(100);
      doc.text(format(new Date(sale.saleDate), "PPPP p"), 14, currentY);
      currentY += 5;
      doc.text(`${t('receipt.customer')}: ${sale.customer?.name || t('history.walkInCustomer')}`, 14, currentY);
      currentY += 5;
      // `sale.user` is the tenant — the shop — so the cashier relation is the
      // only thing that names the individual who rang the sale up.
      doc.text(`${t('receipt.soldBy')}: ${sale.cashier?.name || sale.user?.name || '-'}`, 14, currentY);
      currentY += 8;

      const result = autoTable(doc, {
        head: [[t('po.item'), t('po.quantity'), t('inventory.price'), t('po.total')]],
        body: sale.items.map(item => [
          item.product.name,
          `${item.quantity} ${item.product.unit !== 'EACH' ? `(${item.product.unit})` : ''}`,
          formatCurrency(item.price),
          formatCurrency(item.price * item.quantity),
        ]),
        startY: currentY,
        styles: { font: 'Cairo-Regular', fontStyle: 'normal' },
      });

      currentY = ((result as unknown as { finalY?: number })?.finalY
        ?? (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY
        ?? currentY) + 10;

      doc.setTextColor(0);
      if (sale.discount > 0) {
        doc.text(`${t('pos.subtotal')}: ${formatCurrency(sale.totalAmount)}`, 14, currentY);
        currentY += 7;
        doc.text(`${t('receipt.discount')}: -${formatCurrency(sale.discount)}`, 14, currentY);
        currentY += 7;
      }
      doc.text(`${t('pos.total')}: ${formatCurrency(netTotal)}`, 14, currentY);
      currentY += 7;
      doc.text(`${t('pos.amountPaid')}: ${formatCurrency(sale.amountPaid)}`, 14, currentY);

      doc.save(`Sale-${sale.receiptNo}.pdf`);
    } catch (error) {
      console.error('Failed to build the sale PDF:', error);
    } finally {
      setIsExporting(false);
    }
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
    <>
      {/*
        * The receipt to be reprinted, rendered off screen.
        *
        * It is the real `<Receipt>` — logo, address, tax IDs, cashier and
        * footer included — so a reprint cannot drift from what the POS prints.
        * The wrapper is translated out of view rather than hidden with
        * `display: none`, because the page height has to be measured from a
        * laid-out receipt, and the transform is what stops `<Receipt>`'s own
        * fixed-position toolbar floating over the app.
        */}
      <div
        ref={receiptHostRef}
        aria-hidden
        className="no-print pointer-events-none"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: `${RECEIPT_WIDTH_MM}mm`,
          transform: 'translateX(-200vw)',
        }}
      >
        <Receipt sale={sale as unknown as ReceiptSale} onDone={() => onOpenChange(false)} />
      </div>

      <Dialog open={isOpen} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('history.saleDetailTitle')} #{sale.receiptNo}</DialogTitle>
            <DialogDescription>
              {format(new Date(sale.saleDate), "PPPP p")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-4 text-sm">
                  <div><span className="font-semibold">{t('history.customer')}:</span> {sale.customer?.name || t('history.walkInCustomer')}</div>
                  <div><span className="font-semibold">{t('history.cashier')}:</span> {sale.cashier?.name || "—"}</div>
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
            <Button type="button" variant="outline" onClick={handleDownloadPdf} disabled={isExporting}>
                {isExporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                {t('receipt.downloadPdfButton')}
            </Button>
            <Button type="button" onClick={handlePrint}>
                <Printer className="mr-2 h-4 w-4" />
                {t('receipt.printButton')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
