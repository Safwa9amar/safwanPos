import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import {
  adjustStockLocal, createProductLocal, deleteCategoryLocal, deleteProductsLocal, saveCategoryLocal, updateProductLocal, type ProductForm,
} from "@/lib/offline/catalog-ops";
import { PosLocalDb, setMeta } from "@/lib/offline/db";
import { undoRefused } from "@/lib/offline/effects";
import { isOfflineBlocked } from "@/lib/offline/offline-blocked";
import { pendingOps } from "@/lib/offline/outbox";

let n = 0;
let db: PosLocalDb;
const who = { staffId: null as string | null, role: "owner" as string | null };
const now = () => new Date("2026-12-06T10:00:00.000Z");
const form = (over: Partial<ProductForm> = {}): ProductForm => ({
  name: "Milk", barcodes: ["111"], price: 110, onlinePrice: 120, costPrice: 80, stock: 5, minStock: 2, category: "Dairy", unit: "EACH", image: "", productionDate: null, expiryDate: null, ...over,
});
/** The server refused every waiting operation. */
const refuseAll = async () => undoRefused(db, (await pendingOps(db)).map((o) => ({ ...o, status: "rejected" as const })));

beforeEach(async () => {
  db = new PosLocalDb(`catalog-${++n}`);
  await db.products.put({
    id: "p1", title: "Milk", image: "", category: "Dairy", barcodes: ["111"], price: 110, stock: 8, min_stock: 2, sale_unit: "each", updated_at: "u",
    pos_price: null, online_price: 110, brand: "", description: null, is_available: true,
  });
  await db.categories.put({ id: "Dairy", name: "Dairy", product_count: 1 });
});

describe("createProductLocal", () => {
  it("saves the product and queues product.create under the same id, with the opening cost", async () => {
    const r = await createProductLocal(db, form({ name: "Rice", barcodes: ["999"] }), who, now);
    expect(r.success).toBe(true);
    const id = (r as { id: string }).id;
    expect(await db.products.get(id)).toMatchObject({ title: "Rice", price: 110, stock: 5, review_status: "pending", online_price: 120 });
    expect(await db.product_costs.get(id)).toMatchObject({ last_cost: 80 });
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "product.create", payload: { product_id: id, title: "Rice", barcodes: ["999"], pos_price: 110, online_price: 120, cost_price: 80, stock: 5, sale_unit: "each" } });
  });
  it("refuses a barcode this PC already has, and a role that may not write the catalog, and queues nothing", async () => {
    expect(await createProductLocal(db, form(), who, now)).toMatchObject({ success: false, code: "barcode_taken", field: "barcodes" });
    expect(await createProductLocal(db, form({ barcodes: ["5"] }), { staffId: "s", role: "cashier" }, now)).toMatchObject({ success: false, code: "forbidden" });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("a refused create is taken back", async () => {
    const r = (await createProductLocal(db, form({ barcodes: ["777"] }), who, now)) as { id: string };
    await refuseAll();
    expect(await db.products.get(r.id)).toBeUndefined();
    expect(await db.product_costs.get(r.id)).toBeUndefined();
  });
});

describe("updateProductLocal", () => {
  it("queues only the fields that changed, with what the till saw", async () => {
    expect((await updateProductLocal(db, "p1", form({ name: "Whole milk", price: 120, onlinePrice: 110, stock: undefined }), who, now)).success).toBe(true);
    const [op] = await pendingOps(db);
    expect(op.payload).toEqual({ product_id: "p1", base: { title: "Milk", pos_price: null }, changes: { title: "Whole milk", pos_price: 120 } });
    expect(await db.products.get("p1")).toMatchObject({ title: "Whole milk", price: 120, pos_price: 120 });
  });
  it("shows a changed online price as a waiting suggestion, not as the price", async () => {
    await updateProductLocal(db, "p1", form({ onlinePrice: 130, price: 110 }), who, now);
    expect(await db.products.get("p1")).toMatchObject({ online_price: 110, suggested_price: 130, suggestion_status: "pending" });
  });
  it("queues nothing when nothing changed, and takes an edit back", async () => {
    expect(await updateProductLocal(db, "p1", form({ onlinePrice: 110 }), who, now)).toMatchObject({ success: true });
    expect(await pendingOps(db)).toEqual([]);
    await updateProductLocal(db, "p1", form({ name: "X", onlinePrice: 110 }), who, now);
    await refuseAll();
    expect((await db.products.get("p1"))?.title).toBe("Milk");
  });
  it("does not overwrite a newer value of the server when it takes an edit back", async () => {
    await updateProductLocal(db, "p1", form({ name: "X", onlinePrice: 110 }), who, now);
    await db.products.update("p1", { title: "Server title" });
    await refuseAll();
    expect((await db.products.get("p1"))?.title).toBe("Server title");
  });
  it("refuses a product that is not here, and a barcode used by another product", async () => {
    expect(await updateProductLocal(db, "zzz", form(), who, now)).toMatchObject({ success: false, code: "product_not_found" });
    await db.products.put({ id: "p2", title: "Rice", image: "", category: "", barcodes: ["999"], price: 1, stock: 1, min_stock: 0, sale_unit: "each", updated_at: "u" });
    expect(await updateProductLocal(db, "p1", form({ barcodes: ["111", "999"], onlinePrice: 110 }), who, now)).toMatchObject({ success: false, code: "barcode_taken" });
  });
});

describe("deleteProductsLocal", () => {
  it("queues one delete per product with what the till knew, removes the product and its cost data here, and a refusal puts it back", async () => {
    await db.product_costs.put({ id: "p1", last_cost: 1, avg_cost: 1, value_at_cost: 1, unknown_qty: 0, next_expiry: null, updated_at: "u" });
    await setMeta(db, "costsCursor", "c");
    expect(await deleteProductsLocal(db, ["p1"], who, now)).toEqual({ success: true, count: 1 });
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "product.delete", payload: { product_id: "p1", base: { title: "Milk", category: "Dairy", barcodes: ["111"] } } });
    expect([await db.products.count(), await db.product_costs.count()]).toEqual([0, 0]);
    await refuseAll();
    expect((await db.products.get("p1"))?.title).toBe("Milk");
    expect(await db.product_costs.get("p1")).toBeTruthy();
    expect(await db.meta.get("costsCursor")).toBeUndefined();
  });
});

describe("adjustStockLocal", () => {
  it("moves stock by a difference and queues exactly that; a refusal gives it back", async () => {
    const r = await adjustStockLocal(db, "p1", { direction: "out", qty: 2.5, sub_reason: "damaged", note: "dropped" }, who, now);
    expect(r).toEqual({ data: { stock: 5.5 } });
    const [op] = await pendingOps(db);
    expect(op.payload).toEqual({ product_id: "p1", direction: "out", qty: 2.5, sub_reason: "damaged", note: "dropped" });
    await refuseAll();
    expect((await db.products.get("p1"))?.stock).toBe(8);
  });
  it("refuses a cashier", async () => {
    expect(await adjustStockLocal(db, "p1", { direction: "in", qty: 1, sub_reason: "found" }, { staffId: "s", role: "cashier" }, now)).toMatchObject({ error: "forbidden" });
  });
});

describe("categories", () => {
  it("adds, refuses a name already used (any case), renames with the products, and deletes", async () => {
    expect(await saveCategoryLocal(db, { name: "dairy" }, who, now)).toMatchObject({ success: false, code: "name_taken", field: "name" });
    expect(await saveCategoryLocal(db, { name: "Bakery" }, who, now)).toMatchObject({ success: true });
    expect(await saveCategoryLocal(db, { name: "Milk products", renameFrom: "Dairy" }, who, now)).toMatchObject({ success: true });
    expect((await db.products.get("p1"))?.category).toBe("Milk products");
    expect((await db.categories.toArray()).map((c) => c.name).sort()).toEqual(["Bakery", "Milk products"]);
    expect(await deleteCategoryLocal(db, "Milk products", who, now)).toMatchObject({ success: true });
    expect((await db.products.get("p1"))?.category).toBe("");
    expect((await pendingOps(db)).map((o) => o.kind)).toEqual(["category.save", "category.save", "category.delete"]);
  });
});

describe("offline past the block limit", () => {
  it("a catalog write is refused as a blocked error and saves nothing", async () => {
    await setMeta(db, "lastSyncAt", "2026-11-01T00:00:00.000Z");
    const err = await adjustStockLocal(db, "p1", { direction: "in", qty: 1, sub_reason: "found" }, who, now).catch((e) => e);
    expect(isOfflineBlocked(err)).toBe(true);
    expect((await db.products.get("p1"))?.stock).toBe(8);
    expect(await pendingOps(db)).toEqual([]);
  });
});
