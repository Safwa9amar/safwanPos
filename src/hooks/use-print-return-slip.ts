"use client";

import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useCurrency } from "@/hooks/use-currency";
import { loadPrintSettings, printDocument } from "@/lib/print";
import { returnSlipBody, returnSlipTitle, type ReturnSlipData } from "@/lib/print/templates/return-slip";
import type { TFn } from "@/lib/print/templates/types";

/** Prints the return slip with the device's printer settings (thermal 58 / 80 mm or A4, like the receipt). */
export function usePrintReturnSlip() {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();

  return useCallback(
    async (slip: ReturnSlipData) => {
      const settings = loadPrintSettings();
      const tf = t as unknown as TFn;
      await printDocument({
        body: returnSlipBody({ slip, lang: i18n.language, t: tf, money: (n) => formatCurrency(n), paper: settings.paper, showLogo: settings.showLogo }),
        paper: settings.paper,
        lang: i18n.language,
        title: returnSlipTitle(slip, tf),
        copies: settings.copies,
      });
    },
    [t, i18n.language, formatCurrency]
  );
}
