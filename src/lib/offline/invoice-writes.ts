import { toCompanyProfile } from "@/lib/blink/types/sales";
import { invoiceNumber, invoiceSeqKey } from "@/lib/invoice/number";
import type { InvoiceBuyer, InvoiceCreatePayload, InvoicePaymentMode, InvoiceTotals, InvoiceUpdatePayload, LocalInvoice } from "@/lib/invoice/types";
import { queue } from "@/lib/offline/catalog-ops";
import { getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import type { SyncDevice, UndoPlan } from "@/lib/offline/types";

/*
 * Invoices written on this till: saved locally and queued in ONE transaction (so an offline-too-long refusal leaves
 * nothing behind, and no number is used). The local effect is a row in `invoices`; a refusal removes it again
 * (the undo plan), and the person is told through the sync review list (invoice-issue-text.ts).
 * The counter is in the meta table: `invoiceSeq:<year>`, this till's count for that year. It only moves forward,
 * so a number is never used twice, not even after the server refused the invoice.
 */

export type InvoiceFailure = { success: false; code: "till_not_registered" | "sale_already_invoiced" | "sale_cancelled" | "invoice_not_found" | "invalid_name" };
export type InvoiceResult = ({ success: true; invoice: LocalInvoice }) | InvoiceFailure;

export interface Who {
  staffId: string | null;
}
type Now = () => Date;
const clockNow: Now = () => new Date();

export interface CreateInvoiceInput {
  saleId: string;
  /** The sale is cancelled: no new invoice. */
  saleCancelled?: boolean;
  customerId: string | null;
  customer: InvoiceBuyer;
  paymentMode: InvoicePaymentMode;
  stamp: number;
  totals: InvoiceTotals;
  note: string | null;
  createdByName?: string | null;
}

const blank = (v: string | null | undefined): string | null => {
  const s = (v ?? "").trim();
  return s === "" ? null : s;
};

/** The buyer as it is stored and sent: trimmed, empty = null. */
export function cleanBuyer(b: InvoiceBuyer): InvoiceBuyer {
  return { name: b.name.trim(), address: blank(b.address), phone: blank(b.phone), nif: blank(b.nif), nis: blank(b.nis), rc: blank(b.rc), ai: blank(b.ai) };
}

/** Makes the invoice of a sale: its number, the local row and the queued `invoice.create`. */
export function createInvoiceLocal(db: PosLocalDb, input: CreateInvoiceInput, who: Who, now: Now = clockNow): Promise<InvoiceResult> {
  return db.transaction("rw", db.tables, async () => {
    const device = await getMeta<SyncDevice>(db, "device");
    if (!device) return { success: false, code: "till_not_registered" } as const;
    const customer = cleanBuyer(input.customer);
    if (!customer.name) return { success: false, code: "invalid_name" } as const;
    const sale = await db.sales.get(input.saleId);
    if (input.saleCancelled || sale?.cancellation) return { success: false, code: "sale_cancelled" } as const;
    if ((await db.invoices.where("sale_id").equals(input.saleId).count()) > 0) return { success: false, code: "sale_already_invoiced" } as const;

    const at = now();
    const year = at.getFullYear();
    const counter = ((await getMeta<number>(db, invoiceSeqKey(year))) ?? 0) + 1;
    const shop = await db.settings.get(db.storeId);
    const profile = shop ? toCompanyProfile({ name: shop.name, logo: shop.logo, phone: shop.phone, pos_settings: shop.pos_settings }) : null;
    const number = invoiceNumber(profile?.invoicePrefix, year, device.code, counter);

    const iso = at.toISOString();
    const id = crypto.randomUUID();
    const payload: InvoiceCreatePayload = {
      invoice_id: id,
      sale_id: input.saleId,
      number,
      issued_at: iso,
      customer_id: input.customerId,
      customer,
      payment_mode: input.paymentMode,
      stamp: input.stamp,
      totals: input.totals,
      note: blank(input.note),
    };
    const row: LocalInvoice = {
      id, sale_id: input.saleId, number, issued_at: iso, customer_id: payload.customer_id, customer, payment_mode: payload.payment_mode,
      stamp: payload.stamp, totals: payload.totals, note: payload.note, created_by_name: input.createdByName ?? null, updated_at: iso,
    };
    const effect: UndoPlan = { puts: [{ table: "invoices", row: row as unknown as Record<string, unknown> }] };
    const undo: UndoPlan = { deletes: [{ table: "invoices", id }] };
    // The counter moves only inside this transaction, and never back.
    await setMeta(db, invoiceSeqKey(year), counter);
    await queue(db, "invoice.create", payload, { ...who, role: "owner" }, effect, undo, now);
    return { success: true, invoice: row } as const;
  });
}

export interface UpdateInvoiceInput {
  customer?: InvoiceBuyer;
  customerId?: string | null;
  note?: string | null;
  paymentMode?: InvoicePaymentMode;
  stamp?: number;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Edits the buyer, note, payment mode or stamp of an invoice (the number, date, lines and totals never change). */
export function updateInvoiceLocal(db: PosLocalDb, invoiceId: string, input: UpdateInvoiceInput, who: Who, now: Now = clockNow): Promise<InvoiceResult> {
  return db.transaction("rw", db.tables, async () => {
    const current = await db.invoices.get(invoiceId);
    if (!current) return { success: false, code: "invoice_not_found" } as const;
    const next: Record<string, unknown> = {};
    const base: Record<string, unknown> = {};
    const payload: InvoiceUpdatePayload = { invoice_id: invoiceId };
    const put = <K extends keyof LocalInvoice>(key: K, value: LocalInvoice[K]) => {
      if (same(current[key], value)) return false;
      next[key] = value;
      base[key] = current[key];
      return true;
    };
    if (input.customer) {
      const customer = cleanBuyer(input.customer);
      if (!customer.name) return { success: false, code: "invalid_name" } as const;
      // The whole snapshot is sent (the server wants the full object).
      if (put("customer", customer)) payload.customer = customer;
    }
    if (input.customerId !== undefined && put("customer_id", input.customerId)) payload.customer_id = input.customerId;
    if (input.note !== undefined && put("note", blank(input.note))) payload.note = blank(input.note);
    if (input.paymentMode !== undefined && put("payment_mode", input.paymentMode)) payload.payment_mode = input.paymentMode;
    if (input.stamp !== undefined && put("stamp", input.stamp)) payload.stamp = input.stamp;
    if (Object.keys(next).length === 0) return { success: true, invoice: current } as const;

    const when = now().toISOString();
    const effect: UndoPlan = { patches: [{ table: "invoices", id: invoiceId, fields: { ...next, updated_at: when } }] };
    const undo: UndoPlan = { patches: [{ table: "invoices", id: invoiceId, fields: { ...base, updated_at: current.updated_at } }] };
    await queue(db, "invoice.update", payload, { ...who, role: "owner" }, effect, undo, now);
    return { success: true, invoice: { ...current, ...next, updated_at: when } as LocalInvoice } as const;
  });
}
