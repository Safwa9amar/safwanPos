"use client";

import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { useCurrency } from "@/hooks/use-currency";
import { loadPrintSettings, printDocument } from "@/lib/print";
import { flexyBody, flexyTicketTitle, type FlexyTicketOptions, type FlexyTicketOrder } from "@/lib/print/templates/flexy";
import type { TFn } from "@/lib/print/templates/types";

/** Prints a Flexy top-up ticket / card ticket through the shared print pipeline (device printer settings). */
export function usePrintFlexy() {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();

  return useCallback(
    async (order: FlexyTicketOrder, extra: { shopName?: string | null; redeem?: FlexyTicketOptions["redeem"] } = {}) => {
      const settings = loadPrintSettings();
      const tf = t as unknown as TFn;
      await printDocument({
        body: flexyBody({
          order,
          shopName: extra.shopName ?? null,
          lang: i18n.language,
          t: tf,
          money: (n) => formatCurrency(n),
          paper: settings.paper,
          redeem: extra.redeem ?? null,
        }),
        paper: settings.paper,
        lang: i18n.language,
        title: flexyTicketTitle(order, tf),
        copies: 1, // a card key is printed once
      });
    },
    [t, i18n.language, formatCurrency]
  );
}
