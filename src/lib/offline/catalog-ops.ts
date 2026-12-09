import type { PosLocalDb } from "@/lib/offline/db";
import {
  buildCategoryDelete,
  buildCategorySave,
  buildProductCreate,
  buildProductDelete,
  buildProductUpdate,
  buildStockAdjust,
  type SaveFailure,
  type StockAdjustBody,
  type Who,
} from "@/lib/offline/catalog-payloads";
import { applyCatalogOp, saveFx } from "@/lib/offline/effects";
import { enqueue } from "@/lib/offline/outbox";
import type { UndoPlan } from "@/lib/offline/types";

export type { ProductForm, SaveFailure, StockAdjustBody as AdjustBody, Who } from "@/lib/offline/catalog-payloads";
export type SaveResult = { success: true; id: string } | SaveFailure;
type ProductFormValues = import("@/lib/offline/catalog-payloads").ProductForm;

/*
 * The writers of the products, categories and stock screens: save on this PC and queue, in ONE transaction
 * (so a refused enqueue, e.g. offline too long, leaves nothing behind). The payload, the local effect and
 * its undo come from the pure builders in catalog-payloads.ts; the effect itself is run by effects.ts
 * (`applyCatalogOp`), the same module that re-applies it after a pull and undoes it when the server refuses.
 */

type Now = () => Date;
const clockNow: Now = () => new Date();

/** Queue `kind` and show its effect, in one transaction. */
export function queue(db: PosLocalDb, kind: string, payload: unknown, who: Who, effect: UndoPlan, undo: UndoPlan, now: Now) {
  const opId = crypto.randomUUID();
  const when = now();
  return enqueue(
    db,
    {
      kind,
      opId,
      staffId: who.staffId,
      payload,
      undo,
      apply: async () => {
        await saveFx(db, opId, { effect });
        await applyCatalogOp(db, { opId });
      },
    },
    () => when
  );
}

/** Another product that owns one of the codes, as a unit code or as a carton code (a code is one thing on this till). */
const barcodeOwner = async (db: PosLocalDb, codes: string[], exceptId?: string) => {
  if (!codes.length) return undefined;
  const units = (await db.products.where("barcodes").anyOf(codes).toArray()).find((p) => p.id !== exceptId);
  return units ?? (await db.products.where("pack_barcodes").anyOf(codes).toArray()).find((p) => p.id !== exceptId);
};
/** The unit codes and the carton codes of a form, together: a carton code may not repeat a unit code of the same product either. */
const codesOf = (form: ProductFormValues) => [...new Set([...form.barcodes, ...(form.packBarcodes ?? [])].map((c) => c.trim()).filter(Boolean))];

const categoryKnown = async (db: PosLocalDb, name: string) => !name || !!(await db.categories.get(name)) || (await db.products.where("category").equals(name).count()) > 0;

export function createProductLocal(db: PosLocalDb, form: ProductFormValues, who: Who, now: Now = clockNow): Promise<SaveResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildProductCreate({
      form, id: crypto.randomUUID(), now: now(), who, barcodeOwner: await barcodeOwner(db, codesOf(form)), categoryKnown: await categoryKnown(db, form.category),
    });
    if (!built.success) return built;
    await queue(db, "product.create", built.payload, who, built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function updateProductLocal(db: PosLocalDb, productId: string, form: ProductFormValues, who: Who, now: Now = clockNow): Promise<SaveResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildProductUpdate({
      row: await db.products.get(productId), form, now: now(), who,
      // A barcode may be shared only with the product itself.
      barcodeOwner: await barcodeOwner(db, codesOf(form), productId),
      categoryKnown: await categoryKnown(db, form.category),
    });
    if (!built.success) return built;
    if ("noop" in built) return { success: true, id: built.id } as const;
    await queue(db, "product.update", built.payload, who, built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function deleteProductsLocal(db: PosLocalDb, ids: string[], who: Who, now: Now = clockNow): Promise<{ success: true; count: number } | SaveFailure> {
  return db.transaction("rw", db.tables, async () => {
    let count = 0;
    for (const id of ids) {
      const row = await db.products.get(id);
      if (!row) continue;
      const built = buildProductDelete({
        row, who, cost: await db.product_costs.get(id),
        batchIds: (await db.stock_batches.where("product_id").equals(id).primaryKeys()) as string[],
        movementIds: (await db.stock_movements.where("product_id").equals(id).primaryKeys()) as string[],
      });
      if (!built.success) return built;
      await queue(db, "product.delete", built.payload, who, built.effect, built.undo, now);
      count++;
    }
    return { success: true, count } as const;
  });
}

/** A stock change is always a difference (in / out). There is no way to queue "set stock to 12". */
export function adjustStockLocal(db: PosLocalDb, productId: string, body: StockAdjustBody, who: Who, now: Now = clockNow): Promise<{ data: { stock: number } } | { error: string }> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildStockAdjust({ row: await db.products.get(productId), body, who });
    if ("error" in built) return built;
    await queue(db, "stock.adjust", built.payload, who, built.effect, built.undo, now);
    return { data: built.data };
  });
}

export function saveCategoryLocal(db: PosLocalDb, input: { name: string; renameFrom?: string }, who: Who, now: Now = clockNow): Promise<SaveResult> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildCategorySave({ categories: await db.categories.toArray(), products: await db.products.toArray(), input, who });
    if (!built.success) return built;
    await queue(db, "category.save", built.payload, who, built.effect, built.undo, now);
    return { success: true, id: built.id } as const;
  });
}

export function deleteCategoryLocal(db: PosLocalDb, name: string, who: Who, now: Now = clockNow): Promise<{ success: true } | SaveFailure> {
  return db.transaction("rw", db.tables, async () => {
    const built = buildCategoryDelete({ categories: await db.categories.toArray(), products: await db.products.toArray(), name, who });
    if (!built.success) return built;
    await queue(db, "category.delete", built.payload, who, built.effect, built.undo, now);
    return { success: true } as const;
  });
}
