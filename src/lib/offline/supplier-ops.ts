import { buildPaymentCreate, buildPaymentDelete, buildPaymentUpdate, buildSupplierCreate, buildSupplierDelete, buildSupplierUpdate } from "@/lib/offline/supplier-payloads";
import { queue } from "@/lib/offline/catalog-ops";
import type { PosLocalDb } from "@/lib/offline/db";
import type { SupplierFailure, SupplierForm } from "@/lib/offline/supplier-types";

/*
 * The writers of the supplier screens: save on this PC and queue, in ONE transaction (so an offline-too-long
 * refusal leaves nothing behind). Payload, local effect and undo come from the pure builders
 * (supplier-payloads.ts); the effect is run by effects.ts, like every other queued operation.
 * Suppliers are open to every role (as online), so there is no role check.
 */
export interface Who {
  staffId: string | null;
}
type Now = () => Date;
const clockNow: Now = () => new Date();
export type SupplierResult = { success: true; id: string } | SupplierFailure;

export function createSupplierLocal(db: PosLocalDb, form: SupplierForm, who: Who, now: Now = clockNow): Promise<SupplierResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildSupplierCreate({ form, id: crypto.randomUUID(), now: now() });
    await queue(db, "supplier.create", built.payload, { ...who, role: "owner" }, built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function updateSupplierLocal(db: PosLocalDb, id: string, form: SupplierForm, who: Who, now: Now = clockNow): Promise<SupplierResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildSupplierUpdate({ row: await db.suppliers.get(id), form, now: now() });
    if (!built.success) return built;
    if ("noop" in built) return { success: true, id: built.id } as const;
    await queue(db, "supplier.update", built.payload, { ...who, role: "owner" }, built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function deleteSupplierLocal(db: PosLocalDb, id: string, who: Who, now: Now = clockNow): Promise<SupplierResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildSupplierDelete({
      row: await db.suppliers.get(id),
      orderCount: await db.purchase_orders.where("supplier_id").equals(id).count(),
      payments: await db.supplier_payments.where("supplier_id").equals(id).toArray(),
      credits: await db.supplier_credits.where("supplier_id").equals(id).toArray(),
    });
    if (!built.success) return built;
    await queue(db, "supplier.delete", built.payload, { ...who, role: "owner" }, built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function addSupplierPaymentLocal(db: PosLocalDb, supplierId: string, amount: number, notes: string | null, who: Who, now: Now = clockNow): Promise<SupplierResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildPaymentCreate({ supplier: await db.suppliers.get(supplierId), id: crypto.randomUUID(), amount, notes, now: now() });
    if (!built.success) return built;
    await queue(db, "supplier.payment.create", built.payload, { ...who, role: "owner" }, built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function updateSupplierPaymentLocal(db: PosLocalDb, paymentId: string, amount: number, notes: string | null, who: Who, now: Now = clockNow): Promise<SupplierResult> {
  return db.transaction("rw", db.tables, async () => {
    const payment = await db.supplier_payments.get(paymentId);
    const built = buildPaymentUpdate({ supplier: payment ? await db.suppliers.get(payment.supplier_id) : undefined, payment, amount, notes });
    if (!built.success) return built;
    await queue(db, "supplier.payment.update", built.payload, { ...who, role: "owner" }, built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function deleteSupplierPaymentLocal(db: PosLocalDb, paymentId: string, who: Who, now: Now = clockNow): Promise<SupplierResult> {
  return db.transaction("rw", db.tables, async () => {
    const payment = await db.supplier_payments.get(paymentId);
    const built = buildPaymentDelete({ supplier: payment ? await db.suppliers.get(payment.supplier_id) : undefined, payment });
    if (!built.success) return built;
    await queue(db, "supplier.payment.delete", built.payload, { ...who, role: "owner" }, built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}
