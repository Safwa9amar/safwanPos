import { queue } from "@/lib/offline/catalog-ops";
import type { PosLocalDb } from "@/lib/offline/db";
import { buildDirectPurchaseCreate, buildDirectPurchaseDelete, buildPurchaseOrderCreate, buildPurchaseOrderDelete, buildPurchaseOrderReceive } from "@/lib/offline/purchase-payloads";
import type { Who } from "@/lib/offline/supplier-ops";
import type { DirectPurchaseInput, PurchaseOrderInput, ReceiveLineInput, SupplierFailure } from "@/lib/offline/supplier-types";

/*
 * The writers of the purchase screens (purchase orders, "received now", direct purchases): save on this PC and
 * queue in one transaction, with the payload / effect / undo from purchase-payloads.ts. Open to every role;
 * the cost rows (owner / manager) only move a held cost.
 */
type Now = () => Date;
const clockNow: Now = () => new Date();
export type PurchaseResult = { success: true; id: string } | SupplierFailure;
const as = (who: Who) => ({ ...who, role: "owner" as string | null });

export function createPurchaseOrderLocal(db: PosLocalDb, input: PurchaseOrderInput, who: Who, now: Now = clockNow): Promise<PurchaseResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildPurchaseOrderCreate({
      input, id: crypto.randomUUID(), supplier: await db.suppliers.get(input.supplierId), products: await db.products.toArray(), costs: await db.product_costs.toArray(),
      now: now(), newId: () => crypto.randomUUID(),
    });
    if (!built.success) return built;
    await queue(db, "po.create", built.payload, as(who), built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function receivePurchaseOrderLocal(db: PosLocalDb, poId: string, lines: ReceiveLineInput[], who: Who, now: Now = clockNow): Promise<PurchaseResult> {
  return db.transaction("rw", db.tables, async () => {
    const po = await db.purchase_orders.get(poId);
    const built = buildPurchaseOrderReceive({ po, supplier: po ? await db.suppliers.get(po.supplier_id) : undefined, lines, costs: await db.product_costs.toArray() });
    if (!built.success) return built;
    await queue(db, "po.receive", built.payload, as(who), built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function deletePurchaseOrderLocal(db: PosLocalDb, poId: string, who: Who, now: Now = clockNow): Promise<PurchaseResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildPurchaseOrderDelete({ po: await db.purchase_orders.get(poId) });
    if (!built.success) return built;
    await queue(db, "po.delete", built.payload, as(who), built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function createDirectPurchaseLocal(db: PosLocalDb, input: DirectPurchaseInput, who: Who, now: Now = clockNow): Promise<PurchaseResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildDirectPurchaseCreate({
      input, id: crypto.randomUUID(), products: await db.products.toArray(), costs: await db.product_costs.toArray(), now: now(), newId: () => crypto.randomUUID(),
    });
    if (!built.success) return built;
    await queue(db, "directPurchase.create", built.payload, as(who), built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function deleteDirectPurchaseLocal(db: PosLocalDb, purchaseId: string, who: Who, now: Now = clockNow): Promise<PurchaseResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildDirectPurchaseDelete({ purchase: await db.direct_purchases.get(purchaseId), products: await db.products.toArray() });
    if (!built.success) return built;
    await queue(db, "directPurchase.delete", built.payload, as(who), built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}
