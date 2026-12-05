import { z } from "zod";

import { roundMoney } from "@/lib/money";
import { sameValue, supplierFieldKind } from "@/lib/offline/same-value";
import type { UndoPlan } from "@/lib/offline/stock-types";
import {
  SUPPLIER_FIELDS, type LocalSupplier, type LocalSupplierCredit, type LocalSupplierPayment, type SupplierFailure, type SupplierFieldValues, type SupplierForm,
} from "@/lib/offline/supplier-types";

/*
 * Pure builders for the Stage 3B supplier and supplier-payment operations: given what the person typed and
 * what the till has, they return the operation payload, the local effect and its undo (`UndoPlan`, applied by
 * `op-undo.ts` / the Dexie writer). No database, no clock, no ids: the caller passes them. Suppliers are open
 * to every role (as the online `gate()`), so there is no role check. The server contract is blink-server
 * `pos-sync-suppliers.ts` (payloads) and `pos-sync-supplier-handlers.ts`.
 *
 * The writers (plan Task B6, `supplier-ops.ts`) wrap these with `enqueue`:
 *   enqueue(db, { kind, payload, staffId, undo, apply: () => applyEffect(db, effect) }, now)
 */

const toRecord = (o: object) => o as unknown as Record<string, unknown>;
const nul = (v: string | undefined | null) => (v && v.trim() ? v.trim() : null);
const dateOnly = (v: unknown): string | null => (typeof v === "string" && v ? v.slice(0, 10) : null);

export type Built<P> = { success: true; id: string; payload: P; effect: UndoPlan; undo: UndoPlan };
export type Noop = { success: true; id: string; noop: true };

// ─── Payloads (mirror the server's zod, strict) ─────────────────────────

export interface SupplierCreatePayload extends Required<Omit<SupplierColumns, "status">> {
  supplier_id: string;
  status: "active" | "inactive";
}
export interface SupplierUpdatePayload {
  supplier_id: string;
  base: SupplierFieldValues;
  changes: SupplierFieldValues;
}
export interface SupplierDeletePayload {
  supplier_id: string;
  base: SupplierFieldValues;
}
export interface PaymentCreatePayload {
  payment_id: string;
  supplier_id: string;
  amount: number;
  notes: string | null;
}
export interface PaymentUpdatePayload {
  payment_id: string;
  amount: number;
  notes: string | null;
  /** What the till believed the payment was: the server holds the whole edit when its row differs. */
  base: { amount: number; notes: string | null };
}
export interface PaymentDeletePayload {
  payment_id: string;
}

interface SupplierColumns {
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string;
  address: string | null;
  tax_id: string | null;
  category: string | null;
  payment_terms: string | null;
  delivery_schedule: string | null;
  communication_channel: string | null;
  status: "active" | "inactive";
  logo_url: string | null;
  contract_start_date: string | null;
  contract_end_date: string | null;
  monthly_supply_quota: number | null;
  quality_rating: number | null;
  notes: string | null;
}

const uuid = z.string().uuid();
const optText = z.string().trim().max(500).nullish();
const optDate = z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullish();
const supplierBody = z.object({
  name: z.string().trim().min(1).max(200), contact_name: optText, email: z.string().trim().email().nullish().or(z.literal("")), phone: z.string().trim().min(1).max(40),
  address: optText, tax_id: optText, category: optText, payment_terms: optText, delivery_schedule: optText, communication_channel: optText,
  status: z.enum(["active", "inactive"]).default("active"), logo_url: z.string().url().nullish().or(z.literal("")), contract_start_date: optDate, contract_end_date: optDate,
  monthly_supply_quota: z.number().min(0).nullish(), quality_rating: z.number().int().min(1).max(5).nullish(), notes: z.string().max(2000).nullish(),
});
const baseFields = z.object(Object.fromEntries(SUPPLIER_FIELDS.map((f) => [f, z.unknown()]))).partial().strict();
/** The server's strict shapes, so a test (or a writer) can check a payload before it is queued. */
export const supplierCreateSchema = supplierBody.extend({ supplier_id: uuid });
export const supplierUpdateSchema = z
  .object({ supplier_id: uuid, base: baseFields, changes: supplierBody.partial().strict().refine((c) => Object.keys(c).length > 0) })
  .strict();
export const supplierDeleteSchema = z.object({ supplier_id: uuid, base: baseFields }).strict();
const amountSchema = z.number().positive().max(999_999_999);
export const paymentCreateSchema = z.object({ payment_id: uuid, supplier_id: uuid, amount: amountSchema, notes: z.string().max(1000).nullish() }).strict();
export const paymentUpdateSchema = z
  .object({ payment_id: uuid, amount: amountSchema, notes: z.string().max(1000).nullish(), base: z.object({ amount: z.unknown(), notes: z.unknown() }).partial().strict().optional() })
  .strict();
export const paymentDeleteSchema = z.object({ payment_id: uuid }).strict();

// ─── Suppliers ──────────────────────────────────────────────────────────

/** The form as server columns (the same mapping as the online action). */
export function supplierColumns(f: SupplierForm): SupplierColumns {
  return {
    name: f.name.trim(), contact_name: nul(f.contactName), email: nul(f.email), phone: f.phone.trim(), address: nul(f.address), tax_id: nul(f.taxId),
    category: nul(f.category), payment_terms: nul(f.paymentTerms), delivery_schedule: nul(f.deliverySchedule), communication_channel: nul(f.communicationChannel),
    status: f.status === "INACTIVE" ? "inactive" : "active", logo_url: nul(f.logoUrl), contract_start_date: f.contractStartDate || null, contract_end_date: f.contractEndDate || null,
    monthly_supply_quota: f.monthlySupplyQuota ?? null, quality_rating: f.qualityRating ?? null, notes: nul(f.notes),
  };
}

/** A local row's editable fields as the server compares them (dates by day, never the balance). */
export function supplierEditable(row: LocalSupplier): SupplierFieldValues {
  const r = toRecord(row);
  const out: SupplierFieldValues = {};
  for (const f of SUPPLIER_FIELDS) out[f] = f === "contract_start_date" || f === "contract_end_date" ? dateOnly(r[f]) : (r[f] ?? null);
  return out;
}

export function buildSupplierCreate(i: { form: SupplierForm; id: string; now: Date }): Built<SupplierCreatePayload> {
  const cols = supplierColumns(i.form);
  const iso = i.now.toISOString();
  const row: LocalSupplier = { id: i.id, ...cols, balance: 0, created_at: iso, updated_at: iso };
  return {
    success: true,
    id: i.id,
    payload: { supplier_id: i.id, ...cols },
    effect: { puts: [{ table: "suppliers", row: toRecord(row) }] },
    undo: { deletes: [{ table: "suppliers", id: i.id }] },
  };
}

/** Only what changed, with what the till saw. `noop` when nothing changed (queue nothing). */
export function buildSupplierUpdate(i: { row: LocalSupplier | undefined; form: SupplierForm; now: Date }): Built<SupplierUpdatePayload> | Noop | SupplierFailure {
  const { row } = i;
  if (!row) return { success: false, code: "supplier_not_found" };
  const next = supplierColumns(i.form) as unknown as Record<string, unknown>;
  const cur = toRecord(row);
  const editable = supplierEditable(row) as Record<string, unknown>;
  const changes: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};
  for (const f of SUPPLIER_FIELDS) {
    if (sameValue(next[f], editable[f], supplierFieldKind(f))) continue;
    changes[f] = next[f];
    base[f] = editable[f] ?? null;
  }
  if (!Object.keys(changes).length) return { success: true, id: row.id, noop: true };
  return {
    success: true,
    id: row.id,
    payload: { supplier_id: row.id, base, changes },
    effect: { patches: [{ table: "suppliers", id: row.id, fields: { ...changes, updated_at: i.now.toISOString() } }] },
    undo: { patches: [{ table: "suppliers", id: row.id, fields: { ...Object.fromEntries(Object.keys(changes).map((k) => [k, cur[k] ?? null])), updated_at: row.updated_at } }] },
  };
}

/**
 * Delete is refused locally while orders exist (online: "Cannot delete supplier with existing purchase orders.").
 * The supplier's payments and credits leave this PC with it and come back on undo.
 */
export function buildSupplierDelete(i: {
  row: LocalSupplier | undefined;
  orderCount: number;
  payments: LocalSupplierPayment[];
  credits: LocalSupplierCredit[];
}): Built<SupplierDeletePayload> | SupplierFailure {
  const { row } = i;
  if (!row) return { success: false, code: "supplier_not_found" };
  if (i.orderCount > 0) return { success: false, code: "supplier_in_use" };
  return {
    success: true,
    id: row.id,
    payload: { supplier_id: row.id, base: supplierEditable(row) },
    effect: {
      deletes: [
        { table: "suppliers", id: row.id },
        ...i.payments.map((p) => ({ table: "supplier_payments", id: p.id })),
        ...i.credits.map((c) => ({ table: "supplier_credits", id: c.id })),
      ],
    },
    undo: {
      puts: [
        { table: "suppliers", row: toRecord(row) },
        ...i.payments.map((p) => ({ table: "supplier_payments", row: toRecord(p) })),
        ...i.credits.map((c) => ({ table: "supplier_credits", row: toRecord(c) })),
      ],
    },
  };
}

// ─── Payments ───────────────────────────────────────────────────────────

const validAmount = (n: number) => Number.isFinite(n) && roundMoney(n) > 0 && roundMoney(n) <= 999_999_999;

/** A payment lowers what the shop owes (the balance). */
export function buildPaymentCreate(i: { supplier: LocalSupplier | undefined; id: string; amount: number; notes?: string | null; now: Date }): Built<PaymentCreatePayload> | SupplierFailure {
  if (!i.supplier) return { success: false, code: "supplier_not_found" };
  if (!validAmount(i.amount)) return { success: false, code: "invalid_amount" };
  const amount = roundMoney(i.amount);
  const notes = nul(i.notes);
  const row: LocalSupplierPayment = { id: i.id, supplier_id: i.supplier.id, amount, payment_date: i.now.toISOString(), notes };
  return {
    success: true,
    id: i.id,
    payload: { payment_id: i.id, supplier_id: i.supplier.id, amount, notes },
    effect: { puts: [{ table: "supplier_payments", row: toRecord(row) }], balances: [{ table: "suppliers", id: i.supplier.id, delta: -amount }] },
    undo: { deletes: [{ table: "supplier_payments", id: i.id }], balances: [{ table: "suppliers", id: i.supplier.id, delta: amount }] },
  };
}

/** An edit is an absolute amount; the balance moves by the difference (as `pos_supplier_payment_save`). */
export function buildPaymentUpdate(i: { supplier: LocalSupplier | undefined; payment: LocalSupplierPayment | undefined; amount: number; notes?: string | null }): Built<PaymentUpdatePayload> | SupplierFailure {
  if (!i.payment) return { success: false, code: "payment_not_found" };
  if (!i.supplier) return { success: false, code: "supplier_not_found" };
  if (!validAmount(i.amount)) return { success: false, code: "invalid_amount" };
  const amount = roundMoney(i.amount);
  const notes = nul(i.notes);
  const diff = roundMoney(amount - i.payment.amount);
  return {
    success: true,
    id: i.payment.id,
    payload: { payment_id: i.payment.id, amount, notes, base: { amount: i.payment.amount, notes: i.payment.notes ?? null } },
    effect: { patches: [{ table: "supplier_payments", id: i.payment.id, fields: { amount, notes } }], balances: [{ table: "suppliers", id: i.supplier.id, delta: -diff }] },
    undo: { patches: [{ table: "supplier_payments", id: i.payment.id, fields: { amount: i.payment.amount, notes: i.payment.notes } }], balances: [{ table: "suppliers", id: i.supplier.id, delta: diff }] },
  };
}

/** Deleting a payment gives its amount back to the balance (the supplier may already be gone locally). */
export function buildPaymentDelete(i: { supplier: LocalSupplier | undefined; payment: LocalSupplierPayment | undefined }): Built<PaymentDeletePayload> | SupplierFailure {
  const { payment, supplier } = i;
  if (!payment) return { success: false, code: "payment_not_found" };
  return {
    success: true,
    id: payment.id,
    payload: { payment_id: payment.id },
    effect: { deletes: [{ table: "supplier_payments", id: payment.id }], balances: supplier ? [{ table: "suppliers", id: supplier.id, delta: payment.amount }] : [] },
    undo: { puts: [{ table: "supplier_payments", row: toRecord(payment) }], balances: supplier ? [{ table: "suppliers", id: supplier.id, delta: -payment.amount }] : [] },
  };
}
