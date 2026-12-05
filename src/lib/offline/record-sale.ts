import { toCompanyProfile } from "@/lib/blink/types/sales";
import { getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import { enqueue } from "@/lib/offline/outbox";
import { buildSale, formatReceiptNo, type BuildSaleInput, type BuiltSale } from "@/lib/offline/sale";
import type { SyncDevice } from "@/lib/offline/types";
import { roundMoney } from "@/lib/money";

export type RecordSaleInput = Pick<BuildSaleInput, "items" | "paymentType" | "customer" | "amountPaid" | "discount" | "dueDate" | "cashier"> & { now?: Date };

/**
 * Rings up a sale on this till: receipt number, local sale, stock and customer balance, and the queued
 * `sale.create` operation, all in ONE IndexedDB transaction. Either the sale exists and will be sent,
 * or nothing happened (and no receipt number was used).
 * Throws `till_not_registered` (the till has never synced), or what `buildSale` throws.
 */
export async function recordSale(db: PosLocalDb, input: RecordSaleInput): Promise<BuiltSale> {
  return db.transaction("rw", db.tables, async () => {
    const device = await getMeta<SyncDevice>(db, "device");
    if (!device) throw new Error("till_not_registered");

    const counter = ((await getMeta<number>(db, "receiptSeq")) ?? 0) + 1;
    const shop = await db.settings.get(db.storeId);
    const packs = new Map((await db.packs.toArray()).map((p) => [p.id, p]));
    const built = buildSale({
      ...input,
      saleId: crypto.randomUUID(),
      receiptNo: formatReceiptNo(device.code, counter),
      now: input.now ?? new Date(),
      storeId: db.storeId,
      packs,
      shop: {
        name: shop?.name ?? null,
        companyProfile: shop ? toCompanyProfile({ name: shop.name, logo: shop.logo, phone: shop.phone, pos_settings: shop.pos_settings }) : null,
      },
    });

    await setMeta(db, "receiptSeq", counter);
    await enqueue(
      db,
      { kind: "sale.create", payload: built.payload, opId: built.sale.id, staffId: input.cashier.id },
      () => built.sale.saleDate
    );
    await db.sales.put({ ...built.sale, stockChanges: built.stockChanges, debt: built.debt, cancellation: null });
    for (const change of built.stockChanges) {
      const p = await db.products.get(change.productId);
      if (p) await db.products.update(p.id, { stock: Math.round((p.stock + change.delta + Number.EPSILON) * 1000) / 1000 });
    }
    if (built.debt > 0 && built.sale.customerId) {
      const c = await db.customers.get(built.sale.customerId);
      if (c) await db.customers.update(c.id, { balance: roundMoney(c.balance + built.debt) });
    }
    return built;
  });
}
