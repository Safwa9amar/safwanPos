import type { PackContent } from "@/lib/blink/types/sales";
import type { InvoiceLine } from "@/lib/print/templates/invoice";
import type { InvoicePaymentMode } from "@/lib/invoice/types";
import { roundMoney } from "@/lib/money";

/** What an invoice needs to know about a sale; the till's receipt `Sale`, a local sale and a sales-history row all convert to it. */
export interface InvoiceSale {
  id: string;
  receiptNo: string;
  saleDate: Date;
  /** Before the discount. */
  totalAmount: number;
  discount: number;
  paymentType: "CASH" | "CARD" | "CREDIT";
  customerId: string | null;
  customer: { name: string | null; phone?: string | null } | null;
  lines: InvoiceLine[];
  cancelledAt: Date | null;
  cashierName: string | null;
}

interface SaleLike {
  id: string;
  receiptNo: string;
  saleDate: Date | string;
  totalAmount: number;
  discount: number;
  paymentType: "CASH" | "CARD" | "CREDIT";
  customerId?: string | null;
  customer?: { name: string | null; phone?: string | null } | null;
  cashier?: { name: string | null } | null;
  cancellation?: { at: Date | string } | null;
  items: Array<{ quantity: number; price: number; product: { name: string; unit: string }; packItems?: PackContent[] | null }>;
}

/** Works for the till's `Sale`, a `LocalSale` and a `SaleHistoryRow` (history rows carry no pack contents: those lines list none). */
export function toInvoiceSale(s: SaleLike): InvoiceSale {
  return {
    id: s.id,
    receiptNo: s.receiptNo,
    saleDate: new Date(s.saleDate),
    totalAmount: s.totalAmount,
    discount: s.discount,
    paymentType: s.paymentType,
    customerId: s.customerId ?? null,
    customer: s.customer ?? null,
    lines: s.items.map((i) => ({ name: i.product.name, unit: i.product.unit, quantity: i.quantity, price: i.price, packItems: i.packItems ?? null })),
    cancelledAt: s.cancellation ? new Date(s.cancellation.at) : null,
    cashierName: s.cashier?.name ?? null,
  };
}

/** What the customer pays: the sale's total less its discount (the TTC of the invoice). */
export const saleNet = (s: Pick<InvoiceSale, "totalAmount" | "discount">): number => roundMoney(s.totalAmount - s.discount);

/** The payment mode an invoice starts with: the sale's (cash / card / credit). */
export const paymentModeOf = (s: Pick<InvoiceSale, "paymentType">): InvoicePaymentMode => s.paymentType.toLowerCase() as InvoicePaymentMode;
