
"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Icons } from "../icons";
import { Printer, CheckCircle, Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Sale } from "@/types";
import { useCurrency } from "@/hooks/use-currency";
import { useCallback, useRef, useState } from 'react';
import { useReactToPrint } from 'react-to-print';
import { applyReceiptPageSize, clearReceiptPageSize, RECEIPT_WIDTH_MM } from '@/lib/receipt-print';
import { shortId } from '@/lib/short-id';
import { packContentsLabel } from "@/lib/blink/types/sales";


type ReceiptProps = {
  sale: Sale;
  onDone: () => void;
};

export function Receipt({ sale, onDone }: ReceiptProps) {
  const { t, i18n } = useTranslation("translation");
  const { formatCurrency } = useCurrency();
  const receiptRef = useRef<HTMLDivElement>(null);
  const [isExporting, setIsExporting] = useState(false);

  const companyProfile = sale.user?.companyProfile;
  /*
   * Who sold it.
   *
   * `sale.user` is the TENANT — the account that owns the shop's data — so it
   * is the owner's name on every sale, whoever was at the till. The cashier
   * relation carries the individual. It is null for sales made before cashier
   * attribution existed, and for the owner's own sales, where falling back to
   * the shop's name is the right answer anyway.
   */
  const soldBy = sale.cashier?.name || sale.user?.name || 'N/A';
  const finalTotal = sale.totalAmount - sale.discount;
  const balance = finalTotal - sale.amountPaid;

  /**
   * Sends the on-screen receipt to the printer.
   *
   * The button used to build a PDF and call `doc.save()`, which is a file
   * download — a cashier on a thermal printer got a PDF in ~/Downloads for
   * every sale. The print stylesheet and `.printable-area` markup for real
   * printing already existed and were wired to nothing.
   */
  /*
   * `@page` needs an explicit width AND height.
   *
   * `size: 80mm auto` looks right but is invalid CSS — a length cannot be
   * combined with the `auto` keyword — so the whole declaration is dropped and
   * the browser falls back to A4 or Letter. That is why the receipt printed
   * into the corner of a full sheet.
   *
   * A fixed height is no good either: a one-line receipt would feed 200mm of
   * blank roll. So the height is measured from the rendered receipt just before
   * printing, which works because the preview is laid out at the paper's real
   * width (see RECEIPT_WIDTH_MM below).
   */


  const handlePrint = useReactToPrint({
    contentRef: receiptRef,
    documentTitle: `Receipt-${sale.receiptNo}`,
    onBeforePrint: async () => { applyReceiptPageSize(receiptRef.current); },
    onAfterPrint: () => clearReceiptPageSize(),
  });

  /** Downloads the receipt as a PDF, as a deliberate, separate action. */
  const handleDownloadPdf = async () => {
    setIsExporting(true);
    try {
      // Loaded on demand so the PDF engine stays out of the POS bundle.
      const [{ default: jsPDF }, autoTableModule, { cairoFont }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
        import('@/lib/cairo-font'),
      ]);
      const autoTable = autoTableModule.default;

      const doc = new jsPDF();

      doc.addFileToVFS('Cairo-Regular-normal.ttf', cairoFont);
      doc.addFont('Cairo-Regular-normal.ttf', 'Cairo-Regular', 'normal');
      doc.setFont('Cairo-Regular');

      const pageWidth = doc.internal.pageSize.getWidth();
      const pageCenter = pageWidth / 2;
      // Mirror the PDF layout in Arabic: the "start" column hugs the right edge.
      const rtl = i18n.language === 'ar';
      const startX = rtl ? pageWidth - 14 : 14;
      const endX = rtl ? 14 : pageWidth - 14;
      const startAlign = rtl ? 'right' : 'left';
      const endAlign = rtl ? 'left' : 'right';
      let currentY = 15;

      if (companyProfile?.logoUrl) {
        try {
          doc.addImage(companyProfile.logoUrl, 'PNG', pageCenter - 15, currentY, 30, 30);
          currentY += 35;
        } catch {
          // A logo that will not decode must not block the receipt.
        }
      }

      doc.setFontSize(16);
      doc.text(companyProfile?.name || "SafwanPOS", pageCenter, currentY, { align: 'center' });
      currentY += 8;

      doc.setFontSize(10);
      doc.text(companyProfile?.invoiceTitle || t('receipt.title'), pageCenter, currentY, { align: 'center' });
      currentY += 10;

      doc.setFontSize(8);
      doc.text(`${t('receipt.saleId')}: #${sale.receiptNo}`, startX, currentY, { align: startAlign });
      doc.text(`${t('receipt.date')}: ${new Date(sale.saleDate).toLocaleString()}`, endX, currentY, { align: endAlign });
      currentY += 5;
      doc.text(`${t('receipt.soldBy')}: ${soldBy}`, startX, currentY, { align: startAlign });
      currentY += 5;
      if (sale.customer) {
        doc.text(`${t('receipt.customer')}: ${sale.customer.name}`, startX, currentY, { align: startAlign });
        currentY += 5;
      }
      currentY += 5;

      const mirror = <T,>(cells: T[]): T[] => (rtl ? [...cells].reverse() : cells);

      const result = autoTable(doc, {
        head: [mirror([t('receipt.item'), t('receipt.qty'), t('receipt.price'), t('pos.total')])],
        body: sale.items.map(item => mirror([
          item.packItems && item.packItems.length > 0
            ? `${item.product.name}\n${packContentsLabel(item.packItems, t('pos.packFree'))}`
            : item.product.name,
          String(item.quantity),
          formatCurrency(item.price),
          formatCurrency(item.price * item.quantity),
        ])),
        startY: currentY,
        theme: 'striped',
        headStyles: { fillColor: [22, 163, 74] },
        styles: { font: 'Cairo-Regular', fontStyle: 'normal', halign: rtl ? 'right' : 'left' },
      });

      currentY = ((result as unknown as { finalY?: number })?.finalY
        ?? (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY
        ?? currentY) + 10;

      const addTotalLine = (label: string, value: string, isBold = false) => {
        doc.setFontSize(isBold ? 12 : 10);
        doc.setFont('Cairo-Regular', isBold ? 'bold' : 'normal');
        doc.text(label, startX, currentY, { align: startAlign });
        doc.text(value, endX, currentY, { align: endAlign });
        currentY += (isBold ? 8 : 6);
      };

      addTotalLine(t('pos.subtotal'), formatCurrency(sale.totalAmount));
      if (sale.discount > 0) {
        addTotalLine(t('receipt.discount'), `-${formatCurrency(sale.discount)}`);
      }
      addTotalLine(t('pos.total'), formatCurrency(finalTotal), true);
      addTotalLine(t('pos.amountPaid'), formatCurrency(sale.amountPaid));
      addTotalLine(t('customers.balance'), formatCurrency(balance), true);

      currentY += 5;
      doc.setFontSize(8);
      doc.text(companyProfile?.invoiceFooter || t('receipt.thankYou'), pageCenter, currentY, { align: 'center' });

      doc.save(`Receipt-Sale-${sale.receiptNo}.pdf`);
    } catch (error) {
      console.error('Failed to build the receipt PDF:', error);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex flex-col items-center justify-center p-4 bg-muted/40 min-h-screen">
      <div className="fixed top-4 end-4 no-print space-x-2 rtl:space-x-reverse z-50">
            <Button onClick={onDone}><CheckCircle className="me-2 h-4 w-4"/> {t('receipt.newSaleButton')}</Button>
            <Button variant="outline" onClick={() => handlePrint()}><Printer className="me-2 h-4 w-4"/> {t('receipt.printButton')}</Button>
            <Button variant="outline" onClick={handleDownloadPdf} disabled={isExporting}><Download className="me-2 h-4 w-4"/> {t('receipt.downloadPdfButton')}</Button>
      </div>
      <div ref={receiptRef} className="receipt-paper w-[80mm] max-w-full mx-auto bg-background p-[4mm] rounded-lg shadow-lg printable-area">
         <Card className="shadow-none border-none">
            <CardHeader className="text-center p-4">
                <div className="flex justify-center mb-4">
                    {companyProfile?.logoUrl ? (
                        <img src={companyProfile.logoUrl} alt={companyProfile.name || 'Logo'} className="h-20 object-contain" />
                    ) : (
                        <Icons.logo className="h-12 w-12 text-primary" />
                    )}
                </div>
                <CardTitle>{companyProfile?.name || 'SafwanPOS'}</CardTitle>
                <CardDescription>{companyProfile?.invoiceTitle || t('receipt.title')}</CardDescription>
            </CardHeader>
            <CardContent className="p-4">
                <div className="text-center text-xs text-muted-foreground mb-2 space-y-1">
                    {companyProfile?.address && <p>{companyProfile.address}</p>}
                    <div className="flex flex-wrap justify-center gap-x-3">
                        {companyProfile?.phone && <p className="whitespace-nowrap">{t('receipt.tel')}: {companyProfile.phone}</p>}
                        {companyProfile?.email && <p className="whitespace-nowrap">{t('receipt.email')}: {companyProfile.email}</p>}
                    </div>
                    <div className="flex flex-wrap justify-center gap-x-3">
                        {companyProfile?.taxId1Label && companyProfile.taxId1Value && <p className="whitespace-nowrap">{companyProfile.taxId1Label}: {companyProfile.taxId1Value}</p>}
                        {companyProfile?.taxId2Label && companyProfile.taxId2Value && <p className="whitespace-nowrap">{companyProfile.taxId2Label}: {companyProfile.taxId2Value}</p>}
                    </div>
                </div>
                <Separator />
                <div className="text-xs text-muted-foreground my-2 space-y-0.5">
                    <div className="flex justify-between gap-2">
                        <span>{t('receipt.saleId')}</span>
                        <span>#{sale.receiptNo}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                        <span>{t('receipt.date')}</span>
                        <span className="text-end">{new Date(sale.saleDate).toLocaleString()}</span>
                    </div>
                </div>
                 <div className="text-xs text-muted-foreground mb-4">
                    <p>{t('receipt.soldBy')}: {soldBy}</p>
                    {sale.customer && <p>{t('receipt.customer')}: {sale.customer.name}</p>}
                </div>
                <Separator />
                <div className="my-4 space-y-2">
                    {sale.items.map((item, index) => (
                        <div key={index} className="flex justify-between items-baseline text-sm">
                            <div>
                                <p>{item.product.name}</p>
                                {item.packItems && item.packItems.length > 0 && (
                                    <p className="text-muted-foreground text-xs">{packContentsLabel(item.packItems, t('pos.packFree'))}</p>
                                )}
                                <p className="text-muted-foreground text-xs">
                                    {item.quantity}{item.product.unit !== 'EACH' ? item.product.unit : ''} x {formatCurrency(item.price)}
                                </p>
                            </div>
                            <p>{formatCurrency(item.quantity * item.price)}</p>
                        </div>
                    ))}
                </div>
                <Separator />
                <div className="my-4 space-y-1 text-sm">
                    <div className="flex justify-between">
                        <span>{t('pos.subtotal')}</span>
                        <span>{formatCurrency(sale.totalAmount)}</span>
                    </div>
                     {sale.discount > 0 && (
                       <div className="flex justify-between text-destructive">
                          <span>{t('receipt.discount')}</span>
                          <span>-{formatCurrency(sale.discount)}</span>
                      </div>
                     )}
                     <div className="flex justify-between font-bold text-lg">
                        <span>{t('pos.total')}</span>
                        <span>{formatCurrency(finalTotal)}</span>
                    </div>
                     <Separator className="my-2"/>
                     <div className="flex justify-between">
                        <span>{t('pos.amountPaid')}</span>
                        <span>{formatCurrency(sale.amountPaid)}</span>
                    </div>
                    {Math.abs(balance) >= 0.01 && (
                      <div className="flex justify-between font-semibold text-base mt-2">
                          <span>{t('customers.balance')}</span>
                          <span>{formatCurrency(balance)}</span>
                      </div>
                    )}
                </div>
                <Separator />
                <div className="text-center text-xs text-muted-foreground mt-4 space-y-2">
                    {/* The shop's own closing line replaces the default rather
                        than printing alongside it. */}
                    <p>{companyProfile?.invoiceFooter || t('receipt.thankYou')}</p>
                </div>
            </CardContent>
        </Card>
      </div>
    </div>
  );
}
