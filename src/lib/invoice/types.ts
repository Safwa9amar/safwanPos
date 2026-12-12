/** Invoices (factures): the shapes of the `invoice.*` operations and of the pulled `invoices` rows (see the server contract). */

export const PAYMENT_MODES = ["cash", "card", "credit", "cheque", "transfer"] as const;
export type InvoicePaymentMode = (typeof PAYMENT_MODES)[number];

/** The buyer as printed: a snapshot taken when the invoice is made (a later change to the customer does not rewrite it). */
export interface InvoiceBuyer {
  name: string;
  address: string | null;
  phone: string | null;
  nif: string | null;
  nis: string | null;
  rc: string | null;
  ai: string | null;
}

export interface InvoiceTotals {
  ht: number;
  vat: number;
  /** 0 when the shop shows no VAT. */
  vat_rate: number;
  ttc: number;
}

/** One pulled row of the `invoices` table; also what a queued `invoice.create` shows locally until the pull brings the server's own. */
export interface LocalInvoice {
  id: string;
  sale_id: string;
  number: string;
  issued_at: string;
  customer_id: string | null;
  customer: InvoiceBuyer;
  payment_mode: InvoicePaymentMode;
  stamp: number;
  totals: InvoiceTotals;
  note: string | null;
  created_by_name?: string | null;
  updated_at: string;
}

/** `invoice.create` operation payload. */
export interface InvoiceCreatePayload {
  invoice_id: string;
  sale_id: string;
  number: string;
  issued_at: string;
  customer_id: string | null;
  customer: InvoiceBuyer;
  payment_mode: InvoicePaymentMode;
  stamp: number;
  totals: InvoiceTotals;
  note: string | null;
}

/** `invoice.update` operation payload: only what changed (plus the id). */
export interface InvoiceUpdatePayload {
  invoice_id: string;
  customer?: InvoiceBuyer;
  customer_id?: string | null;
  note?: string | null;
  payment_mode?: InvoicePaymentMode;
  stamp?: number;
}

/** Reasons the server gives for refusing the two operations. */
export const INVOICE_REJECT_CODES = ["sale_not_found", "sale_already_invoiced", "invoice_number_taken", "invoice_not_found"] as const;
