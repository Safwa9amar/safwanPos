import { describe, expect, it } from "vitest";

import { applyPlan, type TableState } from "@/lib/offline/op-undo";
import {
  buildPaymentCreate, buildPaymentDelete, buildPaymentUpdate, buildSupplierCreate, buildSupplierDelete, buildSupplierUpdate,
  paymentCreateSchema, paymentDeleteSchema, paymentUpdateSchema, supplierCreateSchema, supplierDeleteSchema, supplierUpdateSchema,
} from "@/lib/offline/supplier-payloads";
import type { LocalSupplier, LocalSupplierPayment, SupplierForm } from "@/lib/offline/supplier-types";

const U = "d0000000-0000-4000-8000-000000000001";
const P = "f2000000-0000-4000-8000-000000000001";
const now = new Date("2026-12-06T10:00:00.000Z");
const supplier = { id: U, name: "Acme", contact_name: null, email: null, phone: "0550", address: null, tax_id: null, balance: 100, category: null, payment_terms: null, delivery_schedule: null, communication_channel: null, status: "active", logo_url: null, contract_start_date: null, contract_end_date: null, monthly_supply_quota: null, quality_rating: null, notes: null, created_at: "c", updated_at: "u" } as LocalSupplier;
const form = (over: Partial<SupplierForm> = {}): SupplierForm => ({ name: "Acme", phone: "0550", status: "ACTIVE", ...over });
const state = (extra: TableState = {}): TableState => ({ suppliers: { [U]: { ...supplier } }, supplier_payments: {}, ...extra });

/** effect then undo gives back what was there. */
function roundTrip(s: TableState, effect: Parameters<typeof applyPlan>[1], undo: Parameters<typeof applyPlan>[1]) {
  const after = applyPlan(s, effect).state;
  return { after, back: applyPlan(after, undo).state };
}

describe("supplier create", () => {
  it("is a payload the server accepts, with the till's own id", () => {
    const r = buildSupplierCreate({ form: form({ name: " New ", phone: "1", email: "a@b.co", status: "INACTIVE" }), id: "00000000-0000-4000-8000-00000000aaaa", now });
    expect(r.payload).toMatchObject({ supplier_id: "00000000-0000-4000-8000-00000000aaaa", name: "New", phone: "1", email: "a@b.co", status: "inactive", contact_name: null });
    expect(supplierCreateSchema.safeParse(r.payload).success).toBe(true);
    const { after, back } = roundTrip({}, r.effect, r.undo);
    expect(after.suppliers["00000000-0000-4000-8000-00000000aaaa"]).toMatchObject({ name: "New", balance: 0, status: "inactive", created_at: now.toISOString() });
    expect(back.suppliers).toEqual({});
  });
});

describe("supplier update", () => {
  it("carries only what changed, with what the till saw", () => {
    const r = buildSupplierUpdate({ row: supplier, form: form({ phone: "0660", notes: "call first" }), now });
    if (!("payload" in r)) throw new Error("expected a payload");
    expect(r.payload).toEqual({ supplier_id: U, base: { phone: "0550", notes: null }, changes: { phone: "0660", notes: "call first" } });
    expect(supplierUpdateSchema.safeParse(r.payload).success).toBe(true);
    const { after, back } = roundTrip(state(), r.effect, r.undo);
    expect(after.suppliers[U]).toMatchObject({ phone: "0660", notes: "call first", updated_at: now.toISOString() });
    expect(back).toEqual(state());
  });
  it("is a no-op when nothing changed (a blank text equals none)", () => {
    expect(buildSupplierUpdate({ row: supplier, form: form({ contactName: "  " }), now })).toEqual({ success: true, id: U, noop: true });
  });
  it("compares contract dates by day", () => {
    const row = { ...supplier, contract_start_date: "2026-01-02T00:00:00+00:00" };
    expect(buildSupplierUpdate({ row, form: form({ contractStartDate: "2026-01-02" }), now })).toMatchObject({ noop: true });
  });
  it("refuses a missing supplier", () => {
    expect(buildSupplierUpdate({ row: undefined, form: form(), now })).toEqual({ success: false, code: "supplier_not_found" });
  });
  it("never sends a balance", () => {
    expect(supplierUpdateSchema.safeParse({ supplier_id: U, base: {}, changes: { balance: 0 } }).success).toBe(false);
  });
});

describe("supplier delete", () => {
  it("refuses while orders exist, as online", () => {
    expect(buildSupplierDelete({ row: supplier, orderCount: 1, payments: [], credits: [] })).toEqual({ success: false, code: "supplier_in_use" });
    expect(buildSupplierDelete({ row: undefined, orderCount: 0, payments: [], credits: [] })).toEqual({ success: false, code: "supplier_not_found" });
  });
  it("removes the supplier and its payments, and gives them back on undo", () => {
    const pay: LocalSupplierPayment = { id: P, supplier_id: U, amount: 30, payment_date: "d", notes: null };
    const r = buildSupplierDelete({ row: supplier, orderCount: 0, payments: [pay], credits: [] });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toEqual({ supplier_id: U, base: expect.objectContaining({ name: "Acme", phone: "0550" }) });
    expect("balance" in r.payload.base).toBe(false);
    expect(supplierDeleteSchema.safeParse(r.payload).success).toBe(true);
    const s = state({ supplier_payments: { [P]: { ...pay } } });
    const { after, back } = roundTrip(s, r.effect, r.undo);
    expect(after.suppliers).toEqual({});
    expect(after.supplier_payments).toEqual({});
    expect(back).toEqual(s);
  });
});

describe("payments", () => {
  it("a payment lowers the balance; undo puts it back", () => {
    const r = buildPaymentCreate({ supplier, id: P, amount: 30.005, notes: " cash ", now });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toEqual({ payment_id: P, supplier_id: U, amount: 30.01, notes: "cash" });
    expect(paymentCreateSchema.safeParse(r.payload).success).toBe(true);
    const { after, back } = roundTrip(state(), r.effect, r.undo);
    expect(after.suppliers[U].balance).toBe(69.99);
    expect(after.supplier_payments[P]).toMatchObject({ amount: 30.01, supplier_id: U, payment_date: now.toISOString(), notes: "cash" });
    expect(back).toEqual(state());
  });
  it("refuses a non-positive amount or a missing supplier", () => {
    expect(buildPaymentCreate({ supplier, id: P, amount: 0, now })).toEqual({ success: false, code: "invalid_amount" });
    expect(buildPaymentCreate({ supplier, id: P, amount: Number.NaN, now })).toEqual({ success: false, code: "invalid_amount" });
    expect(buildPaymentCreate({ supplier: undefined, id: P, amount: 5, now })).toEqual({ success: false, code: "supplier_not_found" });
  });
  it("an edit moves the balance by the difference", () => {
    const pay: LocalSupplierPayment = { id: P, supplier_id: U, amount: 30, payment_date: "d", notes: null };
    const s = state({ supplier_payments: { [P]: { ...pay } } });
    s.suppliers[U].balance = 70;
    const r = buildPaymentUpdate({ supplier: { ...supplier, balance: 70 }, payment: pay, amount: 50, notes: "x" });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toEqual({ payment_id: P, amount: 50, notes: "x", base: { amount: 30, notes: null } });
    expect(paymentUpdateSchema.safeParse(r.payload).success).toBe(true);
    const { after, back } = roundTrip(s, r.effect, r.undo);
    expect(after.suppliers[U].balance).toBe(50);
    expect(after.supplier_payments[P]).toMatchObject({ amount: 50, notes: "x" });
    expect(back).toEqual(s);
  });
  it("a delete gives the money back to the balance", () => {
    const pay: LocalSupplierPayment = { id: P, supplier_id: U, amount: 30, payment_date: "d", notes: null };
    const s = state({ supplier_payments: { [P]: { ...pay } } });
    s.suppliers[U].balance = 70;
    const r = buildPaymentDelete({ supplier: { ...supplier, balance: 70 }, payment: pay });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toEqual({ payment_id: P });
    expect(paymentDeleteSchema.safeParse(r.payload).success).toBe(true);
    const { after, back } = roundTrip(s, r.effect, r.undo);
    expect(after.suppliers[U].balance).toBe(100);
    expect(after.supplier_payments).toEqual({});
    expect(back).toEqual(s);
    expect(buildPaymentDelete({ supplier, payment: undefined })).toEqual({ success: false, code: "payment_not_found" });
  });
});
