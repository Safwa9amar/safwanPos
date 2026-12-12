import type { InvoiceSale } from "@/lib/invoice/sale-source";
import type { LocalInvoice } from "@/lib/invoice/types";

export interface InvoiceStatusRow {
  invoice: LocalInvoice;
  /** The sale behind it, when this PC has it. */
  sale: InvoiceSale | null;
  /** Created or edited here and not yet settled by the server. */
  waiting: boolean;
}

export type InvoiceStatus = "waiting" | "cancelled" | "synced";

/** One status per row: a cancelled sale shows as such even when the invoice is also waiting. */
export const statusOf = (r: InvoiceStatusRow): InvoiceStatus => (r.sale?.cancelledAt ? "cancelled" : r.waiting ? "waiting" : "synced");

export interface InvoiceFilter {
  query: string;
  /** YYYY-MM-DD, inclusive; "" = open. */
  from: string;
  to: string;
}

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
const ymd = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** Search by number or customer name, date range on the issue day, newest first. */
export function filterInvoices(rows: InvoiceStatusRow[], f: InvoiceFilter): InvoiceStatusRow[] {
  const q = norm(f.query.trim());
  return rows
    .filter((r) => {
      if (q && !norm(r.invoice.number).includes(q) && !norm(r.invoice.customer.name).includes(q)) return false;
      const day = ymd(r.invoice.issued_at);
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
      return true;
    })
    .sort((a, b) => (a.invoice.issued_at < b.invoice.issued_at ? 1 : a.invoice.issued_at > b.invoice.issued_at ? -1 : 0));
}
