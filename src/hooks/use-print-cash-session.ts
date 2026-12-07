"use client";

import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/context/auth-context";
import { useCurrency } from "@/hooks/use-currency";
import { loadPrintSettings, printDocument } from "@/lib/print";
import { cashSessionBody, cashSessionTitle, type CashSessionPrint } from "@/lib/print/templates/cash-session";
import type { TFn } from "@/lib/print/templates/types";

/** Prints the drawer report with the device's printer settings (thermal 58 / 80 mm or A4). */
export function usePrintCashSession() {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { user } = useAuth();
  const shopName = user?.store.name ?? null;

  return useCallback(
    async (data: CashSessionPrint) => {
      const settings = loadPrintSettings();
      const tf = t as unknown as TFn;
      await printDocument({
        body: cashSessionBody({ data, shopName, lang: i18n.language, t: tf, money: (n) => formatCurrency(n), paper: settings.paper }),
        paper: settings.paper,
        lang: i18n.language,
        title: cashSessionTitle(data, tf),
        copies: 1,
      });
    },
    [t, i18n.language, formatCurrency, shopName]
  );
}
