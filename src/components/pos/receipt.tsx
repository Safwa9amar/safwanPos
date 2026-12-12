
"use client";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Icons } from "../icons";
import { Printer, CheckCircle, Download, FileText } from "lucide-react";
import { CreateInvoiceDialog } from "@/components/invoices/create-invoice-dialog";
import { toInvoiceSale } from "@/lib/invoice/sale-source";
import { useTranslation } from "react-i18next";
import { Sale } from "@/types";
import { useCurrency } from "@/hooks/use-currency";
import { useCallback, useEffect, useRef, useState } from 'react';
import { PAPERS, usePrintSettings } from '@/lib/print';
import type { ReceiptSale } from '@/lib/print/templates/receipt';
import { usePrintReceipt } from '@/hooks/use-print-receipt';
import { packContentsLabel } from "@/lib/blink/types/sales";
import { lineTotal } from "@/lib/cart-math";
import { vatFor } from "@/lib/vat";
import { receiptDiscountPercent } from "@/lib/line-price";


type ReceiptProps = {
  sale: Sale;
  onDone: () => void;
  /** Print as soon as the receipt appears, if the device is set to (till only). */
  autoPrint?: boolean;
  /** Old debt the customer paid down with this sale, and what they owe now. */
  oldDebt?: { paid: number; newBalance: number } | null;
};

export function Receipt({ sale, onDone, autoPrint = false, oldDebt = null }: ReceiptProps) {
  const { t, i18n } = useTranslation("translation");
  const { formatCurrency } = useCurrency();
  const [isExporting, setIsExporting] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);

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
  const vat = vatFor(finalTotal, companyProfile);

  const { print, savePdf } = usePrintReceipt();
  const { settings } = usePrintSettings();
  const paper = PAPERS[settings.paper];

  const handlePrint = useCallback(() => {
    print(sale as unknown as ReceiptSale).catch((error) => console.error('Failed to print the receipt:', error));
  }, [print, sale]);

  // Auto-print once, as soon as the receipt is on screen.
  const autoPrinted = useRef(false);
  useEffect(() => {
    if (!autoPrint || autoPrinted.current) return;
    autoPrinted.current = true;
    handlePrint();
  }, [autoPrint, handlePrint]);

  /** Downloads the receipt as a PDF, as a deliberate, separate action. */
  const handleDownloadPdf = async () => {
    setIsExporting(true);
    try {
      await savePdf(sale as unknown as ReceiptSale);
    } catch (error) {
      console.error('Failed to build the receipt PDF:', error);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="flex min-h-full flex-col items-center gap-6 bg-muted/40 p-4 sm:p-6">
      <div className="no-print flex w-full max-w-3xl flex-wrap items-center justify-center gap-2 sm:justify-end">
            <Button onClick={onDone}><CheckCircle className="me-2 h-4 w-4"/> {t('receipt.newSaleButton')}</Button>
            <Button variant="outline" onClick={handlePrint}><Printer className="me-2 h-4 w-4"/> {t('receipt.printButton')}</Button>
            <Button variant="outline" onClick={handleDownloadPdf} disabled={isExporting}><Download className="me-2 h-4 w-4"/> {t('receipt.downloadPdfButton')}</Button>
            <Button variant="outline" onClick={() => setInvoiceOpen(true)}><FileText className="me-2 h-4 w-4"/> {t('invoices.button')}</Button>
      </div>
      <CreateInvoiceDialog open={invoiceOpen} onOpenChange={setInvoiceOpen} sale={invoiceOpen ? toInvoiceSale(sale) : null} />
      <div className="receipt-paper max-w-full mx-auto bg-background p-[4mm] rounded-lg shadow-lg" style={{ width: `${paper.widthMm}mm` }}>
         <Card className="shadow-none border-none">
            <CardHeader className="text-center p-4">
                {settings.showLogo && <div className="flex justify-center mb-4">
                    {companyProfile?.logoUrl ? (
                        <img src={companyProfile.logoUrl} alt={companyProfile.name || 'Logo'} className="h-20 object-contain" />
                    ) : (
                        <Icons.logo className="h-12 w-12 text-primary" />
                    )}
                </div>}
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
                                {receiptDiscountPercent(item.listPrice, item.price) !== null && item.listPrice != null && (
                                    <p className="text-muted-foreground text-xs">
                                        <s>{formatCurrency(item.listPrice)}</s> <bdi dir="ltr">-{receiptDiscountPercent(item.listPrice, item.price)}%</bdi>
                                    </p>
                                )}
                            </div>
                            <p>{formatCurrency(lineTotal(item.price, item.quantity))}</p>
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
                        <span>{vat ? t('receipt.vatTotal') : t('pos.total')}</span>
                        <span>{formatCurrency(finalTotal)}</span>
                    </div>
                     {vat && (
                       <>
                         <div className="flex justify-between">
                            <span>{t('receipt.vatNet')}</span>
                            <span>{formatCurrency(vat.net)}</span>
                         </div>
                         <div className="flex justify-between">
                            <span>{t('receipt.vatLine', { rate: vat.rate })}</span>
                            <span>{formatCurrency(vat.vat)}</span>
                         </div>
                       </>
                     )}
                     <Separator className="my-2"/>
                     <div className="flex justify-between">
                        <span>{t('pos.amountPaid')}</span>
                        <span>{formatCurrency(sale.amountPaid)}</span>
                    </div>
                    {oldDebt && oldDebt.paid > 0 && (
                      <>
                        <div className="flex justify-between">
                          <span>{t('pos.pay.oldDebtPaid')}</span>
                          <span>{formatCurrency(oldDebt.paid)}</span>
                        </div>
                        <div className="flex justify-between font-semibold">
                          <span>{t('customers.newBalance')}</span>
                          <span>{formatCurrency(oldDebt.newBalance)}</span>
                        </div>
                      </>
                    )}
                    {Math.abs(balance) >= 0.01 && (
                      <div className="flex justify-between font-semibold text-base mt-2">
                          <span>{t('customers.balance')}</span>
                          <span>{formatCurrency(balance)}</span>
                      </div>
                    )}
                </div>
                {settings.showFooter && <><Separator />
                <div className="text-center text-xs text-muted-foreground mt-4 space-y-2">
                    {/* The shop's own closing line replaces the default rather
                        than printing alongside it. */}
                    <p>{companyProfile?.invoiceFooter || t('receipt.thankYou')}</p>
                </div></>}
            </CardContent>
        </Card>
      </div>
    </div>
  );
}
