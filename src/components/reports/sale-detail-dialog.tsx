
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
import { netAfterReturns } from "@/lib/sale-return";
import { vatFor } from "@/lib/vat";
import { Separator } from "../ui/separator";
import { format } from "date-fns";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "../ui/table";
import { Badge } from "../ui/badge";
import { Ban, Download, FileText, Loader2, Printer, Undo2 } from "lucide-react";
import { CreateInvoiceDialog } from "@/components/invoices/create-invoice-dialog";
import { toInvoiceSale } from "@/lib/invoice/sale-source";
import { ScrollArea } from "../ui/scroll-area";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { usePrintReceipt } from "@/hooks/use-print-receipt";
import type { ReceiptSale } from "@/lib/print/templates/receipt";

interface SaleDetailDialogProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    sale: SaleHistoryRow | null;
}

export function SaleDetailDialog({ isOpen, onOpenChange, sale }: SaleDetailDialogProps) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const [isExporting, setIsExporting] = useState(false);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const { print, savePdf } = usePrintReceipt();

  /** Reprints a past sale with the same receipt the till prints. */
  const handlePrint = () => {
    if (!sale) return;
    print(sale as unknown as ReceiptSale).catch((error) => console.error('Failed to print the receipt:', error));
  };

  /** Downloads the receipt as a PDF (same document, correctly shaped Arabic). */
  const handleDownloadPdf = async () => {
    if (!sale) return;
    setIsExporting(true);
    try {
      await savePdf(sale as unknown as ReceiptSale);
    } catch (error) {
      console.error('Failed to build the sale PDF:', error);
    } finally {
      setIsExporting(false);
    }
  };

  if (!sale) return null;

  const netTotal = roundMoney(sale.totalAmount - sale.discount);
  const balanceDue = roundMoney(netTotal - sale.amountPaid);
  const vat = vatFor(netTotal, sale.user?.companyProfile);

  const cancellation = sale.cancellation;
  const returnedAmount = sale.returnedAmount ?? 0;
  const returns = sale.returns ?? [];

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
      <Dialog open={isOpen} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('history.saleDetailTitle')} <bdi>#{sale.receiptNo}</bdi></DialogTitle>
            <DialogDescription>
              {format(new Date(sale.saleDate), "PPPP p")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
              {cancellation && (
                <div role="status" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm space-y-1">
                  <p className="flex items-center gap-2 font-semibold text-destructive">
                    <Ban className="h-4 w-4" />
                    {t('history.cancel.bannerTitle')}
                  </p>
                  <p>
                    {cancellation.byName
                      ? t('history.cancel.bannerBy', { name: cancellation.byName, date: format(cancellation.at, "PPp") })
                      : format(cancellation.at, "PPp")}
                  </p>
                  {cancellation.reason && (
                    <p>{t('history.cancel.reason')}: {t(`history.cancel.reasons.${cancellation.reason}`)}</p>
                  )}
                  {cancellation.note && <p className="text-muted-foreground break-words">{cancellation.note}</p>}
                  <p>{t('history.cancel.bannerRefundCash', { amount: formatCurrency(cancellation.refundCash) })}</p>
                  {cancellation.refundCredit > 0 && (
                    <p>{t('history.cancel.bannerRefundCredit', { amount: formatCurrency(cancellation.refundCredit) })}</p>
                  )}
                </div>
              )}
              {returnedAmount > 0 && (
                <div role="status" className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm space-y-2">
                  <p className="flex items-center justify-between gap-2 font-semibold">
                    <span className="flex items-center gap-2"><Undo2 className="h-4 w-4" />{t('history.return.detailTitle')}</span>
                    <span className="whitespace-nowrap tabular-nums">{formatCurrency(returnedAmount)}</span>
                  </p>
                  {returns.map((r) => (
                    <div key={r.id} className="rounded border bg-background/60 p-2 space-y-1">
                      <p className="text-xs text-muted-foreground">
                        {format(r.createdAt, "PPp")}{r.staffName ? ` · ${r.staffName}` : ""}{r.reason ? ` · ${t(`history.return.reasons.${r.reason}`)}` : ""}
                      </p>
                      <ul className="space-y-0.5">
                        {r.lines.map((l) => (
                          <li key={l.saleItemId} className="flex items-center justify-between gap-2">
                            <span className="min-w-0 break-words"><bdi>{l.quantity}</bdi> × {l.title}</span>
                            <span className="whitespace-nowrap tabular-nums">{formatCurrency(l.amount)}</span>
                          </li>
                        ))}
                      </ul>
                      {r.note && <p className="text-muted-foreground break-words">{r.note}</p>}
                      <p className="text-xs">
                        {r.refundCash > 0 && <span>{t('history.return.backInCash')}: <span className="whitespace-nowrap tabular-nums">{formatCurrency(r.refundCash)}</span> </span>}
                        {r.refundCredit > 0 && <span>{t('history.return.removedFromDebt')}: <span className="whitespace-nowrap tabular-nums">{formatCurrency(r.refundCredit)}</span> </span>}
                        {!r.restock && <span className="text-muted-foreground">{t('history.return.slip.notRestocked')}</span>}
                      </p>
                    </div>
                  ))}
                </div>
              )}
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
                              <TableHead className="text-end">{t('inventory.price')}</TableHead>
                              <TableHead className="text-end">{t('po.total')}</TableHead>
                          </TableRow>
                      </TableHeader>
                      <TableBody>
                          {sale.items.map(item => (
                              <TableRow key={item.id}>
                                  <TableCell>{item.product.name}</TableCell>
                                  <TableCell className="text-center">
                                    {item.quantity} {item.product.unit !== 'EACH' && `(${item.product.unit})`}
                                    {(item.returnedQuantity ?? 0) > 0 && <div className="text-xs text-amber-700 dark:text-amber-400">{t('history.return.alreadyReturned', { qty: item.returnedQuantity })}</div>}
                                  </TableCell>
                                  <TableCell className="text-end">{formatCurrency(item.price)}</TableCell>
                                  <TableCell className="text-end">{formatCurrency(item.price * item.quantity)}</TableCell>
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
                                  <TableCell colSpan={3} className="text-end font-semibold">{t('pos.subtotal')}</TableCell>
                                  <TableCell className="text-end font-semibold">{formatCurrency(sale.totalAmount)}</TableCell>
                              </TableRow>
                              <TableRow>
                                  <TableCell colSpan={3} className="text-end font-semibold">{t('receipt.discount')}</TableCell>
                                  <TableCell className="text-end font-semibold">-{formatCurrency(sale.discount)}</TableCell>
                              </TableRow>
                          </>
                      )}
                      <TableRow>
                          <TableCell colSpan={3} className="text-end font-bold text-lg">{vat ? t('receipt.vatTotal') : t('pos.total')}</TableCell>
                          <TableCell className={cn("text-end font-bold text-lg", cancellation && "line-through text-muted-foreground")}>{formatCurrency(netTotal)}</TableCell>
                      </TableRow>
                      {returnedAmount > 0 && (
                          <>
                              <TableRow>
                                  <TableCell colSpan={3} className="text-end font-semibold">{t('history.return.valueReturned')}</TableCell>
                                  <TableCell className="text-end font-semibold whitespace-nowrap tabular-nums"><bdi dir="ltr">-{formatCurrency(returnedAmount)}</bdi></TableCell>
                              </TableRow>
                              <TableRow>
                                  <TableCell colSpan={3} className="text-end font-bold">{t('history.return.netAfter')}</TableCell>
                                  <TableCell className="text-end font-bold whitespace-nowrap tabular-nums">{formatCurrency(netAfterReturns(sale.totalAmount, sale.discount, returnedAmount))}</TableCell>
                              </TableRow>
                          </>
                      )}
                      {vat && (
                          <>
                              <TableRow>
                                  <TableCell colSpan={3} className="text-end font-semibold">{t('receipt.vatNet')}</TableCell>
                                  <TableCell className="text-end font-semibold">{formatCurrency(vat.net)}</TableCell>
                              </TableRow>
                              <TableRow>
                                  <TableCell colSpan={3} className="text-end font-semibold">{t('receipt.vatLine', { rate: vat.rate })}</TableCell>
                                  <TableCell className="text-end font-semibold">{formatCurrency(vat.vat)}</TableCell>
                              </TableRow>
                          </>
                      )}
                          <TableRow>
                          <TableCell colSpan={3} className="text-end font-semibold">{t('pos.amountPaid')}</TableCell>
                          <TableCell className="text-end font-semibold">{formatCurrency(sale.amountPaid)}</TableCell>
                      </TableRow>
                          <TableRow>
                          <TableCell colSpan={3} className="text-end font-semibold">{t('customers.balance')}</TableCell>
                          <TableCell className="text-end font-semibold">{formatCurrency(balanceDue)}</TableCell>
                      </TableRow>
                  </TableFooter>
              </Table>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {t('history.close')}
            </Button>
            <Button type="button" variant="outline" onClick={handleDownloadPdf} disabled={isExporting}>
                {isExporting ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Download className="me-2 h-4 w-4" />}
                {t('receipt.downloadPdfButton')}
            </Button>
            <Button type="button" variant="outline" onClick={() => setInvoiceOpen(true)}>
                <FileText className="me-2 h-4 w-4" />
                {t('invoices.button')}
            </Button>
            <Button type="button" onClick={handlePrint}>
                <Printer className="me-2 h-4 w-4" />
                {t('receipt.printButton')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CreateInvoiceDialog open={invoiceOpen} onOpenChange={setInvoiceOpen} sale={invoiceOpen ? toInvoiceSale(sale) : null} />
    </>
  );
}
