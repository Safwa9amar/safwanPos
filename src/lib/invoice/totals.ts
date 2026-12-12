import { roundMoney } from "@/lib/money";
import { vatFor } from "@/lib/vat";
import type { InvoiceTotals } from "@/lib/invoice/types";

/**
 * HT / TVA / TTC of an invoice for a sale. Prices on the shelf already include VAT, so the TTC is what the customer paid
 * (the sale's total less its discount) and the VAT part is cut out of it (`vatFor`). A shop with no VAT shows one total:
 * HT = TTC, no VAT.
 */
export function invoiceTotals(
  netTotal: number,
  shop: { vatMode?: string | null; vatRate?: number | null } | null | undefined,
): InvoiceTotals {
  const ttc = roundMoney(netTotal);
  const v = vatFor(ttc, shop);
  return v ? { ht: v.net, vat: v.vat, vat_rate: v.rate, ttc: v.total } : { ht: ttc, vat: 0, vat_rate: 0, ttc };
}
