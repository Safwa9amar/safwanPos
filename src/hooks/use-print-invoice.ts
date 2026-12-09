"use client";

import { trackFeature } from "@/lib/usage";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { useCurrency } from "@/hooks/use-currency";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import type { InvoiceSale } from "@/lib/invoice/sale-source";
import type { LocalInvoice } from "@/lib/invoice/types";
import { downloadPdf, loadPrintSettings, printDocument } from "@/lib/print";
import type { InvoicePaper } from "@/lib/print/invoice-paper";
import { INVOICE_CSS, invoiceBody, invoiceTitle, type InvoiceModel } from "@/lib/print/templates/invoice";
import type { TFn } from "@/lib/print/templates/types";

export interface InvoicePrintArgs {
  invoice: LocalInvoice;
  sale: InvoiceSale;
  shop: CompanyProfile | null;
  paper: InvoicePaper;
}

/** Prints / saves the invoice of a sale on A4 or A5, in the app's language (document direction follows it). */
export function usePrintInvoice() {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();

  const build = useCallback(
    ({ invoice, sale, shop, paper }: InvoicePrintArgs) => {
      const tf = t as unknown as TFn;
      const model: InvoiceModel = {
        t: tf,
        lang: i18n.language,
        money: (n) => formatCurrency(n),
        showLogo: loadPrintSettings().showLogo,
        shop,
        invoice: { number: invoice.number, issuedAt: invoice.issued_at, buyer: invoice.customer, paymentMode: invoice.payment_mode, stamp: invoice.stamp, totals: invoice.totals, note: invoice.note },
        lines: sale.lines,
        discount: sale.discount,
        cancelled: sale.cancelledAt ? { at: sale.cancelledAt } : null,
      };
      return { body: invoiceBody(model), paper, lang: i18n.language, title: invoiceTitle(model), extraCss: INVOICE_CSS, copies: 1 };
    },
    [t, i18n.language, formatCurrency]
  );

  const print = useCallback((args: InvoicePrintArgs) => { trackFeature("invoice.print"); return printDocument(build(args)); }, [build]);
  const savePdf = useCallback((args: InvoicePrintArgs) => downloadPdf({ ...build(args), filename: `Invoice-${args.invoice.number}.pdf` }), [build]);
  return { print, savePdf };
}
