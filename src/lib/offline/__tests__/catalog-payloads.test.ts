import { describe, expect, it } from "vitest";

import {
  buildCategoryDelete, buildCategorySave, buildProductCreate, buildProductDelete, buildProductUpdate, buildStockAdjust, canWriteCatalog,
  stockAdjustSchema, type ProductForm,
} from "@/lib/offline/catalog-payloads";
import { applyPlan, type TableState } from "@/lib/offline/op-undo";
import type { LocalCategory, LocalProductCost, LocalProductFull } from "@/lib/offline/stock-types";

const owner = { staffId: null as string | null, role: "owner" as string | null };
const cashier = { staffId: "s1", role: "cashier" as string | null };
const now = new Date("2026-12-06T10:00:00.000Z");
const milk: LocalProductFull = {
  id: "p1", title: "Milk", image: "", category: "Dairy", barcodes: ["111"], price: 110, stock: 8, min_stock: 2, sale_unit: "each", updated_at: "u",
  pos_price: null, online_price: 110, brand: "", description: null, is_available: true,
  suggested_price: null, suggestion_status: null, production_date: null, expiry_date: null, photos: [],
};
const dairy: LocalCategory = { id: "Dairy", name: "Dairy", product_count: 1 };
const form = (over: Partial<ProductForm> = {}): ProductForm => ({
  name: "Milk", barcodes: ["111"], price: 110, onlinePrice: 120, costPrice: 80, stock: 5, minStock: 2, category: "Dairy", unit: "EACH", image: "", productionDate: null, expiryDate: null, ...over,
});
const state = (): TableState => ({
  products: { p1: { ...milk } },
  categories: { Dairy: { ...dairy } },
  product_costs: {},
});
/** Applying the effect and then the undo must give back what was there. */
function roundTrip(effect: object, undo: object, start: TableState = state()) {
  const after = applyPlan(start, effect).state;
  expect(applyPlan(after, undo).state).toEqual(start);
  return after;
}

describe("roles", () => {
  it("only the owner and managers write the catalog", () => {
    expect([null, "owner", "manager", "cashier", "repair"].map((r) => canWriteCatalog(r))).toEqual([false, true, true, false, false]);
  });
});

describe("buildProductCreate", () => {
  const args = { form: form({ name: "Rice", barcodes: ["999"] }), id: "new-id", now, who: owner, barcodeOwner: undefined, categoryKnown: true };
  it("builds the payload under the client id, with the opening cost, and a local row", () => {
    const r = buildProductCreate(args);
    expect(r).toMatchObject({ success: true, id: "new-id" });
    if (!r.success) return;
    expect(r.payload).toEqual({
      product_id: "new-id", title: "Rice", barcodes: ["999"], pos_price: 110, online_price: 120, cost_price: 80, stock: 5, min_stock: 2, category: "Dairy",
      sale_unit: "each", image: "", production_date: null, expiry_date: null,
    });
    const after = roundTrip(r.effect, r.undo);
    expect(after.products["new-id"]).toMatchObject({ title: "Rice", price: 110, stock: 5, review_status: "pending", online_price: 120, pos_price: 110, created_at: now.toISOString() });
    expect(after.product_costs["new-id"]).toMatchObject({ last_cost: 80, avg_cost: 80, value_at_cost: 400 });
  });
  it("leaves the cost out when none was typed, and creates the category it names (undone with it)", () => {
    const r = buildProductCreate({ ...args, form: form({ barcodes: ["9"], costPrice: 0, category: "Bakery" }), categoryKnown: false });
    if (!r.success) throw new Error("expected success");
    expect("cost_price" in r.payload).toBe(false);
    const after = roundTrip(r.effect, r.undo);
    expect(after.categories.Bakery).toBeTruthy();
    expect(after.product_costs["new-id"]).toBeUndefined();
  });
  it("trims and de-duplicates barcodes", () => {
    const r = buildProductCreate({ ...args, form: form({ barcodes: [" 9 ", "9", ""] }) });
    expect(r.success && r.payload.barcodes).toEqual(["9"]);
  });
  it("refuses a barcode this PC already has, and a role that may not write the catalog", () => {
    expect(buildProductCreate({ ...args, barcodeOwner: milk })).toEqual({ success: false, code: "barcode_taken", field: "barcodes", detail: "Milk" });
    expect(buildProductCreate({ ...args, who: cashier })).toEqual({ success: false, code: "forbidden" });
  });
});

describe("buildProductUpdate", () => {
  const args = { row: milk, who: owner, now, barcodeOwner: undefined, categoryKnown: true };
  it("carries only the fields that changed, with what the till saw", () => {
    const r = buildProductUpdate({ ...args, form: form({ name: "Whole milk", price: 120, onlinePrice: 110, stock: undefined }) });
    if (!r.success || !("payload" in r)) throw new Error("expected a change");
    expect(r.payload).toEqual({ product_id: "p1", base: { title: "Milk", pos_price: null }, changes: { title: "Whole milk", pos_price: 120 } });
    const after = roundTrip(r.effect, r.undo);
    expect(after.products.p1).toMatchObject({ title: "Whole milk", price: 120, pos_price: 120 });
  });
  it("shows a changed online price as a waiting suggestion, not as the price", () => {
    const r = buildProductUpdate({ ...args, form: form({ onlinePrice: 130, price: 110 }) });
    if (!r.success || !("payload" in r)) throw new Error("expected a change");
    expect(r.payload.changes).toEqual({ online_price: 130 });
    expect(r.payload.base).toEqual({ online_price: 110 });
    const after = roundTrip(r.effect, r.undo);
    expect(after.products.p1).toMatchObject({ online_price: 110, suggested_price: 130, suggestion_status: "pending" });
  });
  it("does not treat the till price shown by the form as a change when pos_price was unset", () => {
    expect(buildProductUpdate({ ...args, form: form({ onlinePrice: 110, price: 110 }) })).toEqual({ success: true, id: "p1", noop: true });
  });
  it("nothing changed: nothing to queue", () => {
    expect(buildProductUpdate({ ...args, row: { ...milk, pos_price: 110 }, form: form({ onlinePrice: 110 }) })).toEqual({ success: true, id: "p1", noop: true });
  });
  it("a changed category is created locally when new, and undone", () => {
    const r = buildProductUpdate({ ...args, form: form({ onlinePrice: 110, price: 110, category: "Bakery" }), categoryKnown: false });
    if (!r.success || !("payload" in r)) throw new Error("expected a change");
    expect(r.payload.changes).toEqual({ category: "Bakery" });
    const after = roundTrip(r.effect, r.undo);
    expect([after.products.p1.category, !!after.categories.Bakery]).toEqual(["Bakery", true]);
  });
  it("refuses a barcode used by another product, and a role that may not", () => {
    expect(buildProductUpdate({ ...args, form: form({ barcodes: ["111", "999"] }), barcodeOwner: { ...milk, id: "p2", title: "Rice" } })).toEqual({ success: false, code: "barcode_taken", field: "barcodes", detail: "Rice" });
    expect(buildProductUpdate({ ...args, form: form(), who: cashier })).toEqual({ success: false, code: "forbidden" });
  });
  it("never sends stock or a cost", () => {
    const r = buildProductUpdate({ ...args, form: form({ name: "X", onlinePrice: 110, stock: 99, costPrice: 5 }) });
    if (!r.success || !("payload" in r)) throw new Error("expected a change");
    expect(Object.keys(r.payload.changes)).toEqual(["title"]);
  });
});

describe("buildProductDelete", () => {
  const cost: LocalProductCost = { id: "p1", last_cost: 1, avg_cost: 1, value_at_cost: 1, unknown_qty: 0, next_expiry: null, updated_at: "u" };
  it("carries the editable fields the till knew, removes the product, its cost and its history here, and puts them back on undo", () => {
    const r = buildProductDelete({ row: milk, cost, who: owner, batchIds: ["b1"], movementIds: ["m1"] });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toMatchObject({ product_id: "p1", base: { title: "Milk", category: "Dairy", barcodes: ["111"], pos_price: null, online_price: 110 } });
    expect("stock" in r.payload.base).toBe(false);
    const start = state();
    start.product_costs.p1 = { ...cost };
    start.stock_batches = { b1: { id: "b1" } };
    start.stock_movements = { m1: { id: "m1" } };
    const after = applyPlan(start, r.effect).state;
    expect([after.products.p1, after.product_costs.p1, after.stock_batches.b1, after.stock_movements.m1]).toEqual([undefined, undefined, undefined, undefined]);
    const back = applyPlan(after, r.undo);
    expect(back.state.products.p1).toMatchObject({ title: "Milk" });
    expect(back.state.product_costs.p1).toMatchObject({ last_cost: 1 });
    expect(back.resetMeta).toEqual(["costsCursor"]);
  });
  it("refuses a role that may not", () => {
    expect(buildProductDelete({ row: milk, who: cashier })).toEqual({ success: false, code: "forbidden" });
  });
});

describe("buildStockAdjust", () => {
  it("moves stock by a difference and queues exactly that", () => {
    const r = buildStockAdjust({ row: milk, body: { direction: "out", qty: 2.5, sub_reason: "damaged", note: "dropped" }, who: owner });
    if (!("data" in r)) throw new Error("expected success");
    expect(r.data).toEqual({ stock: 5.5 });
    expect(r.payload).toEqual({ product_id: "p1", direction: "out", qty: 2.5, sub_reason: "damaged", note: "dropped" });
    const after = roundTrip(r.effect, r.undo);
    expect(after.products.p1.stock).toBe(5.5);
  });
  it("an arrival keeps its buy price and expiry; an exit never carries one", () => {
    const inn = buildStockAdjust({ row: milk, body: { direction: "in", qty: 3, sub_reason: "found", unit_cost: 80, expiry_date: "2026-12-30" }, who: owner });
    expect("payload" in inn && inn.payload).toEqual({ product_id: "p1", direction: "in", qty: 3, sub_reason: "found", unit_cost: 80, expiry_date: "2026-12-30" });
    const out = buildStockAdjust({ row: milk, body: { direction: "out", qty: 1, sub_reason: "lost", unit_cost: 9 } as never, who: owner });
    expect("payload" in out && "unit_cost" in out.payload).toBe(false);
  });
  it("cannot be built as an absolute count", () => {
    // @ts-expect-error there is no way to type "set stock to 12"
    buildStockAdjust({ row: milk, body: { direction: "in", qty: 1, sub_reason: "found", set_to: 12 }, who: owner });
    const r = buildStockAdjust({ row: milk, body: { direction: "in", qty: 1, sub_reason: "found", set_to: 12 } as never, who: owner });
    expect("payload" in r && "set_to" in r.payload).toBe(false);
    expect(stockAdjustSchema.safeParse({ product_id: "00000000-0000-4000-8000-000000000001", direction: "in", qty: 3, sub_reason: "found", set_to: 12 }).success).toBe(false);
    expect(stockAdjustSchema.safeParse({ product_id: "00000000-0000-4000-8000-000000000001", direction: "out", qty: 1, sub_reason: "found" }).success).toBe(false);
  });
  it("refuses zero, negative, non-numeric, a cashier, and a product that is not here", () => {
    for (const qty of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(buildStockAdjust({ row: milk, body: { direction: "in", qty, sub_reason: "found" }, who: owner })).toEqual({ error: "invalid_quantity" });
    }
    expect(buildStockAdjust({ row: milk, body: { direction: "out", qty: 1, sub_reason: "found" } as never, who: owner })).toEqual({ error: "invalid_quantity" });
    expect(buildStockAdjust({ row: milk, body: { direction: "in", qty: 1, sub_reason: "found" }, who: cashier })).toEqual({ error: "forbidden" });
    expect(buildStockAdjust({ row: undefined, body: { direction: "in", qty: 1, sub_reason: "found" }, who: owner })).toEqual({ error: "product_not_found" });
  });
});

describe("categories", () => {
  const args = { categories: [dairy], products: [milk], who: owner };
  it("adds a category and undoes it", () => {
    const r = buildCategorySave({ ...args, input: { name: " Bakery " } });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toEqual({ name: "Bakery" });
    expect(roundTrip(r.effect, r.undo).categories.Bakery).toMatchObject({ name: "Bakery", product_count: 0 });
  });
  it("refuses a name already used, in any case", () => {
    expect(buildCategorySave({ ...args, input: { name: "dairy" } })).toEqual({ success: false, code: "name_taken", field: "name" });
  });
  it("renames with its products and undoes both", () => {
    const r = buildCategorySave({ ...args, input: { name: "Milk products", renameFrom: "Dairy" } });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toEqual({ name: "Milk products", rename_from: "Dairy" });
    const after = roundTrip(r.effect, r.undo);
    expect(after.products.p1.category).toBe("Milk products");
    expect(after.categories.Dairy).toBeUndefined();
    expect(after.categories["Milk products"]).toMatchObject({ product_count: 1 });
  });
  it("refuses to rename a category that is not here, and a cashier", () => {
    expect(buildCategorySave({ ...args, input: { name: "A", renameFrom: "Nope" } })).toEqual({ success: false, code: "category_not_found" });
    expect(buildCategorySave({ ...args, input: { name: "A" }, who: cashier })).toEqual({ success: false, code: "forbidden" });
  });
  it("deletes a category, leaving its products uncategorised, and undoes both", () => {
    const r = buildCategoryDelete({ ...args, name: "Dairy" });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toEqual({ name: "Dairy" });
    const after = roundTrip(r.effect, r.undo);
    expect([after.categories.Dairy, after.products.p1.category]).toEqual([undefined, ""]);
    expect(buildCategoryDelete({ ...args, name: "Nope" })).toEqual({ success: false, code: "category_not_found" });
  });
});

describe("buildProductUpdate — per-field comparison", () => {
  it("sends a barcode that only gains a leading zero", () => {
    const row = { ...milk, barcodes: ["012345678905"] };
    const r = buildProductUpdate({ row, form: form({ barcodes: ["0012345678905"], onlinePrice: undefined }), now, who: owner, barcodeOwner: undefined, categoryKnown: true });
    expect(r).toMatchObject({ success: true, payload: { changes: { barcodes: ["0012345678905"] }, base: { barcodes: ["012345678905"] } } });
  });
});

describe("carton and price levels in the payloads", () => {
  const extra = { packQty: 24, packPrice: 216, price2: 100, price3: 95, packBarcodes: [" 999 ", "999", ""] };
  it("a create sends only what is set, under the agreed names, and the local row keeps them", () => {
    const r = buildProductCreate({ form: form({ name: "Rice", barcodes: ["777"], ...extra }), id: "new-id", now, who: owner, barcodeOwner: undefined, categoryKnown: true });
    if (!r.success) throw new Error("expected success");
    expect(r.payload).toMatchObject({ pack_qty: 24, pack_price: 216, price_2: 100, price_3: 95, pack_barcodes: ["999"], barcodes: ["777"] });
    const after = roundTrip(r.effect, r.undo);
    expect(after.products["new-id"]).toMatchObject({ pack_qty: 24, pack_price: 216, price_2: 100, price_3: 95, pack_barcodes: ["999"] });
    const bare = buildProductCreate({ form: form({ name: "Rice", barcodes: ["777"], packQty: null, packPrice: null, price2: null, price3: null, packBarcodes: [] }), id: "x", now, who: owner, barcodeOwner: undefined, categoryKnown: true });
    if (!bare.success) throw new Error("expected success");
    for (const k of ["pack_qty", "pack_price", "price_2", "price_3", "pack_barcodes"]) expect(k in bare.payload).toBe(false);
  });
  it("a create refuses a carton code equal to a unit code of the same product, and one another product owns", () => {
    expect(buildProductCreate({ form: form({ barcodes: ["777"], packBarcodes: ["777"] }), id: "x", now, who: owner, barcodeOwner: undefined, categoryKnown: true })).toMatchObject({ success: false, code: "barcode_taken", field: "packBarcodes" });
    expect(buildProductCreate({ form: form({ barcodes: ["777"], packBarcodes: ["111"] }), id: "x", now, who: owner, barcodeOwner: milk, categoryKnown: true })).toMatchObject({ success: false, code: "barcode_taken", field: "packBarcodes", detail: "Milk" });
  });
  it("an update carries only the changed ones, base null for what was missing; null clears", () => {
    const r = buildProductUpdate({ row: milk, form: form({ stock: undefined, onlinePrice: 110, ...extra }), who: owner, now, barcodeOwner: undefined, categoryKnown: true });
    if (!r.success || !("payload" in r)) throw new Error("expected a change");
    expect(r.payload).toEqual({
      product_id: "p1",
      base: { pack_qty: null, pack_price: null, price_2: null, price_3: null, pack_barcodes: [] },
      changes: { pack_qty: 24, pack_price: 216, price_2: 100, price_3: 95, pack_barcodes: ["999"] },
    });
    // The undo puts back "none" for what the row never had.
    const after = applyPlan(state(), r.effect).state;
    expect(after.products.p1).toMatchObject({ pack_qty: 24, price_2: 100, pack_barcodes: ["999"] });
    expect(applyPlan(after, r.undo).state.products.p1).toMatchObject({ pack_qty: null, price_2: null, pack_barcodes: null, price: 110 });
    const stored = { ...milk, pack_qty: 24, pack_price: 216, price_2: 100, pack_barcodes: ["999"] };
    const cleared = buildProductUpdate({ row: stored, form: form({ stock: undefined, onlinePrice: 110, packQty: null, packPrice: null, price2: null, packBarcodes: [] }), who: owner, now, barcodeOwner: undefined, categoryKnown: true });
    if (!cleared.success || !("payload" in cleared)) throw new Error("expected a change");
    expect(cleared.payload.changes).toEqual({ pack_qty: null, pack_price: null, price_2: null, pack_barcodes: [] });
  });
  it("an update that leaves the fields out (undefined) keeps them, and an unchanged form is a noop", () => {
    const stored = { ...milk, pack_qty: 24, pack_price: 216 };
    const r = buildProductUpdate({ row: stored, form: form({ stock: undefined, onlinePrice: 110 }), who: owner, now, barcodeOwner: undefined, categoryKnown: true });
    expect("noop" in r && r.noop).toBe(true);
    const same = buildProductUpdate({ row: stored, form: form({ stock: undefined, onlinePrice: 110, packQty: 24, packPrice: 216, price2: null, price3: null, packBarcodes: [] }), who: owner, now, barcodeOwner: undefined, categoryKnown: true });
    expect("noop" in same && same.noop).toBe(true);
  });
});
