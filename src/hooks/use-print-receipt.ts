"use client";

import { trackFeature } from "@/lib/usage";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useCurrency } from "@/hooks/use-currency";
import { downloadPdf, loadPrintSettings, printDocument } from "@/lib/print";
import { receiptBody, receiptTitle, type ReceiptSale } from "@/lib/print/templates/receipt";
import type { TFn } from "@/lib/print/templates/types";

/**
 * Prints / exports a sale receipt with the device's printer settings. Used by
 * the till (after a sale) and by the reprint in sales history, so both produce
 * the same document.
 */
export function usePrintReceipt() {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();

  const build = useCallback(
    (sale: ReceiptSale) => {
      const settings = loadPrintSettings();
      const tf = t as unknown as TFn;
      return {
        settings,
        request: {
          body: receiptBody({
            sale,
            lang: i18n.language,
            t: tf,
            money: (n) => formatCurrency(n),
            paper: settings.paper,
            showLogo: settings.showLogo,
            showFooter: settings.showFooter,
          }),
          paper: settings.paper,
          lang: i18n.language,
          title: receiptTitle(sale, tf),
        },
      };
    },
    [t, i18n.language, formatCurrency]
  );

  const print = useCallback(
    async (sale: ReceiptSale) => {
      const { settings, request } = build(sale);
      await printDocument({ ...request, copies: settings.copies });
      trackFeature("receipt.print");
    },
    [build]
  );

  const savePdf = useCallback(
    async (sale: ReceiptSale) => {
      const { request } = build(sale);
      await downloadPdf({ ...request, filename: `Receipt-${sale.receiptNo}.pdf` });
    },
    [build]
  );

  return { print, savePdf };
}
