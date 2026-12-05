import type { PosRole } from "@/lib/blink/types/core";
import type { PosLocalDb } from "@/lib/offline/db";
import { enqueue } from "@/lib/offline/outbox";
import { roundMoney } from "@/lib/money";

export type CancelReason = "mistake" | "customer_return" | "wrong_items" | "duplicate" | "other";

export interface CancelSaleInput {
  saleId: string;
  reason: CancelReason;
  note?: string;
  /** Who is cancelling (owner: staffId null). Owner and manager only, as online. */
  by: { staffId: string | null; name: string; role: PosRole };
  now?: Date;
}

/**
 * Cancels a sale made on this till: stock and the customer's debt go back on this PC at once, and a
 * `sale.cancel` operation is queued (the server runs the same `pos_cancel_sale` as the online button).
 * Throws `not_found`, `already_cancelled` or `not_allowed`.
 */
export async function cancelSaleLocal(db: PosLocalDb, input: CancelSaleInput): Promise<void> {
  if (input.by.role !== "owner" && input.by.role !== "manager") throw new Error("not_allowed");
  const now = input.now ?? new Date();
  const note = input.note?.trim() || null;

  await db.transaction("rw", db.tables, async () => {
    const sale = await db.sales.get(input.saleId);
    if (!sale) throw new Error("not_found");
    if (sale.cancellation) throw new Error("already_cancelled");

    await enqueue(
      db,
      { kind: "sale.cancel", payload: { sale_id: sale.id, reason: input.reason, ...(note ? { note } : {}), actor_name: input.by.name }, staffId: input.by.staffId },
      () => now
    );
    await db.sales.update(sale.id, { cancellation: { at: now, reason: input.reason, note, byName: input.by.name } });
    for (const change of sale.stockChanges) {
      const p = await db.products.get(change.productId);
      if (p) await db.products.update(p.id, { stock: Math.round((p.stock - change.delta + Number.EPSILON) * 1000) / 1000 });
    }
    if (sale.debt > 0 && sale.customerId) {
      const c = await db.customers.get(sale.customerId);
      if (c) await db.customers.update(c.id, { balance: Math.max(0, roundMoney(c.balance - sale.debt)) });
    }
  });
}
