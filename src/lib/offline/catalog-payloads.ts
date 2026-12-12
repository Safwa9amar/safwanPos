import { z } from "zod";

import { ADJUST_IN_REASONS, ADJUST_OUT_REASONS } from "@/lib/inventory";
import { canSee, type Actor } from "@/lib/offline/roles";
import { productFieldKind, sameValue } from "@/lib/offline/same-value";
import type { LocalCategory, LocalProductCost, LocalProductFull, UndoPlan } from "@/lib/offline/stock-types";

/*
 * Pure builders for the Stage 3A operations (products, categories, stock): given what the person typed and
 * what the till has, they return the operation payload, the local effect and its undo. No database, no clock,
 * no ids (the caller passes them). The writers (plan Task A9, `catalog-ops.ts`) wrap these with `enqueue`:
 *   enqueue(db, { kind, payload, staffId: who.staffId, undo, apply: () => applyEffect(db, effect) }, now)
 * The server contract is blink-server `pos-sync-catalog.ts`.
 *
 * A write context (`WriteCtx` in `write-ctx.ts`, Stage 2) satisfies `Who` as it is: `{ staffId, role }`.
 */

/** Who is at the till. */
export interface Who {
  /** The staff member acting (null = the owner). */
  staffId: string | null;
  /** Who is acting: a role string (its defaults) or a user carrying stored permissions. */
  role: Actor;
}
export interface SaveFailure {
  success: false;
  code: "barcode_taken" | "name_taken" | "forbidden" | "product_not_found" | "category_not_found" | "offline_blocked";
  field?: string;
  detail?: string;
}

/** Catalog writes need `products_manage` (the owner and managers by default, as on the server). */
export const canWriteCatalog = (role: Actor) => canSee(role, "perm:products_manage");
/** Adjusting stock and counting it need `stock_adjust`. */
export const canAdjustStock = (role: Actor) => canSee(role, "perm:stock_adjust");
const forbidden: SaveFailure = { success: false, code: "forbidden" };

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const roundMoney = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const clean = (codes: string[]) => [...new Set(codes.map((c) => c.trim()).filter(Boolean))];
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What the product form edits (`ProductFormValues` after the form's own validation). */
export interface ProductForm {
  name: string;
  barcodes: string[];
  /** Till price. */
  price: number;
  onlinePrice?: number;
  /** Opening buy price: create only. */
  costPrice?: number | null;
  /** Opening stock: create only. */
  stock?: number;
  minStock: number;
  /** Category name, "" = none. */
  category: string;
  /** EACH, KG, … */
  unit: string;
  image: string;
  productionDate: string | null;
  expiryDate: string | null;
  /**
   * Carton and price levels. `undefined` = not part of this save (a create leaves it out, an update keeps what is stored);
   * `null` / `[]` = cleared.
   */
  packQty?: number | null;
  packPrice?: number | null;
  price2?: number | null;
  price3?: number | null;
  /** Codes printed on the carton (unit codes stay in `barcodes`). */
  packBarcodes?: string[];
}

// ─── Payload types (mirror blink-server pos-sync-catalog.ts) ────────────

export interface ProductCreatePayload {
  product_id: string;
  title: string;
  barcodes: string[];
  pos_price: number;
  online_price: number;
  cost_price?: number;
  stock: number;
  min_stock: number;
  category: string;
  sale_unit: string;
  image: string;
  production_date: string | null;
  expiry_date: string | null;
  /** Only present when set (a new product with no carton / levels sends none of them). */
  pack_qty?: number;
  pack_price?: number;
  price_2?: number;
  price_3?: number;
  pack_barcodes?: string[];
}
/** The editable fields a till may send in `changes` / `base`. Never stock, never a balance. */
export type ProductFieldValues = Partial<{
  title: string; description: string | null; brand: string; category: string; barcodes: string[]; pos_price: number | null; online_price: number;
  cost_price: number | null; min_stock: number; sale_unit: string; production_date: string | null; expiry_date: string | null; is_available: boolean; image: string;
  pack_qty: number | null; pack_price: number | null; price_2: number | null; price_3: number | null; pack_barcodes: string[];
}>;
export interface ProductUpdatePayload {
  product_id: string;
  /** What the till believed each changed field was. */
  base: ProductFieldValues;
  changes: ProductFieldValues;
}
export interface ProductDeletePayload {
  product_id: string;
  base: ProductFieldValues;
}
/** A stock change is a DIFFERENCE with a reason. There is no field for an absolute stock. */
export type StockAdjustBody =
  | { direction: "in"; qty: number; sub_reason: (typeof ADJUST_IN_REASONS)[number]; unit_cost?: number; expiry_date?: string; note?: string }
  | { direction: "out"; qty: number; sub_reason: (typeof ADJUST_OUT_REASONS)[number]; note?: string };
export type StockAdjustPayload = StockAdjustBody & { product_id: string };
export interface CategorySavePayload {
  name: string;
  rename_from?: string;
}
export interface CategoryDeletePayload {
  name: string;
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** The same strict shape the server accepts: an unknown key (an absolute stock) makes it invalid. */
export const stockAdjustSchema = z.discriminatedUnion("direction", [
  z.object({
    product_id: z.string().uuid(), direction: z.literal("in"), qty: z.number().positive().max(1_000_000), sub_reason: z.enum(ADJUST_IN_REASONS),
    unit_cost: z.number().positive().max(100_000_000).optional(), expiry_date: day.optional(), note: z.string().trim().max(300).optional(),
  }).strict(),
  z.object({
    product_id: z.string().uuid(), direction: z.literal("out"), qty: z.number().positive().max(1_000_000), sub_reason: z.enum(ADJUST_OUT_REASONS),
    note: z.string().trim().max(300).optional(),
  }).strict(),
]);

/** The editable fields of a local row, as the server compares them (no stock, no costs). */
export function editableFields(p: LocalProductFull): Required<Omit<ProductFieldValues, "cost_price" | "pack_qty" | "pack_price" | "price_2" | "price_3" | "pack_barcodes">> {
  return {
    title: p.title, description: p.description ?? null, brand: p.brand ?? "", category: p.category, barcodes: p.barcodes, pos_price: p.pos_price ?? null,
    online_price: p.online_price ?? p.price, min_stock: p.min_stock, sale_unit: p.sale_unit, production_date: p.production_date ?? null,
    expiry_date: p.expiry_date ?? null, is_available: p.is_available ?? true, image: p.image,
  };
}

const toRecord = (o: object) => o as unknown as Record<string, unknown>;

/** The carton and price-level fields of a create: only what is set (the row gets nulls / [] for the rest, the payload leaves them out). */
function extraOf(form: ProductForm) {
  const packBarcodes = clean(form.packBarcodes ?? []);
  const set = (n: number | null | undefined) => (n != null && Number.isFinite(n) && n > 0 ? roundMoney(n) : null);
  const qty = form.packQty != null && Number.isFinite(form.packQty) && form.packQty > 0 ? round3(form.packQty) : null;
  const price = set(form.packPrice);
  const p2 = set(form.price2);
  const p3 = set(form.price3);
  return {
    row: { pack_qty: qty, pack_price: price, price_2: p2, price_3: p3, pack_barcodes: packBarcodes },
    payload: {
      ...(qty != null ? { pack_qty: qty } : {}), ...(price != null ? { pack_price: price } : {}),
      ...(p2 != null ? { price_2: p2 } : {}), ...(p3 != null ? { price_3: p3 } : {}),
      ...(packBarcodes.length ? { pack_barcodes: packBarcodes } : {}),
    },
  };
}

/** The failure for a code already in use: the field it sits in (a carton code clash shows under the carton codes). */
function codeTaken(form: ProductForm, owner: LocalProductFull | undefined): SaveFailure | null {
  const units = new Set(clean(form.barcodes));
  const packs = clean(form.packBarcodes ?? []);
  if (packs.some((c) => units.has(c))) return { success: false, code: "barcode_taken", field: "packBarcodes", detail: form.name.trim() };
  if (!owner) return null;
  const theirs = new Set([...owner.barcodes, ...(owner.pack_barcodes ?? [])]);
  const onlyPack = !clean(form.barcodes).some((c) => theirs.has(c)) && packs.some((c) => theirs.has(c));
  return { success: false, code: "barcode_taken", field: onlyPack ? "packBarcodes" : "barcodes", detail: owner.title };
}

// ─── Products ───────────────────────────────────────────────────────────

export type BuiltCreate = { success: true; id: string; payload: ProductCreatePayload; effect: UndoPlan; undo: UndoPlan };

export function buildProductCreate(i: {
  form: ProductForm;
  id: string;
  now: Date;
  who: Who;
  /** Another local product that already has one of the barcodes. */
  barcodeOwner: LocalProductFull | undefined;
  /** The category the form names exists locally ("" counts as known). */
  categoryKnown: boolean;
}): BuiltCreate | SaveFailure {
  if (!canWriteCatalog(i.who.role)) return forbidden;
  const { form, id } = i;
  const barcodes = clean(form.barcodes);
  const extra = extraOf(form);
  const taken = codeTaken(form, i.barcodeOwner);
  if (taken) return taken;
  const iso = i.now.toISOString();
  const online = form.onlinePrice && form.onlinePrice > 0 ? form.onlinePrice : form.price;
  const cost = form.costPrice && form.costPrice > 0 ? form.costPrice : null;
  const stock = form.stock ?? 0;
  const unit = form.unit.toLowerCase();
  const row: LocalProductFull = {
    id, title: form.name.trim(), image: form.image, category: form.category, barcodes, price: form.price, stock, min_stock: form.minStock, sale_unit: unit, updated_at: iso,
    description: null, photos: form.image ? [form.image] : [], brand: "", pos_price: form.price, online_price: online, blink_price: online,
    production_date: form.productionDate, expiry_date: form.expiryDate, is_available: true, review_status: "pending", review_note: null,
    suggested_price: null, suggestion_status: null, library_product_id: null, created_at: iso,
    ...extra.row,
  };
  const payload: ProductCreatePayload = {
    product_id: id, title: row.title, barcodes, pos_price: form.price, online_price: online, ...(cost ? { cost_price: cost } : {}), stock, min_stock: form.minStock,
    category: form.category, sale_unit: unit, image: form.image, production_date: form.productionDate, expiry_date: form.expiryDate,
    ...extra.payload,
  };
  const costRow: LocalProductCost | null = cost
    ? { id, last_cost: cost, avg_cost: cost, value_at_cost: round3(cost * stock), unknown_qty: 0, next_expiry: form.expiryDate, updated_at: iso }
    : null;
  const newCategory = !!form.category && !i.categoryKnown;
  const effect: UndoPlan = {
    puts: [
      { table: "products", row: toRecord(row) },
      ...(costRow ? [{ table: "product_costs", row: toRecord(costRow) }] : []),
      ...(newCategory ? [{ table: "categories", row: toRecord({ id: form.category, name: form.category, product_count: 0 } satisfies LocalCategory) }] : []),
    ],
  };
  const undo: UndoPlan = { deletes: [{ table: "products", id }, { table: "product_costs", id }, ...(newCategory ? [{ table: "categories", id: form.category }] : [])] };
  return { success: true, id, payload, effect, undo };
}

export type BuiltUpdate = { success: true; id: string; payload: ProductUpdatePayload; effect: UndoPlan; undo: UndoPlan };

/** Only what changed, with what the till saw. `{ noop: true }` when nothing changed (queue nothing). */
export function buildProductUpdate(i: {
  row: LocalProductFull | undefined;
  form: ProductForm;
  now: Date;
  who: Who;
  barcodeOwner: LocalProductFull | undefined;
  categoryKnown: boolean;
}): BuiltUpdate | { success: true; id: string; noop: true } | SaveFailure {
  if (!canWriteCatalog(i.who.role)) return forbidden;
  const { row, form } = i;
  if (!row) return { success: false, code: "product_not_found" };
  const barcodes = clean(form.barcodes);
  const taken = codeTaken(form, i.barcodeOwner && i.barcodeOwner.id !== row.id ? i.barcodeOwner : undefined);
  if (taken) return taken;

  const changes: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};
  const diff = (field: string, next: unknown, current: unknown, baseValue: unknown = current) => {
    if (sameValue(next, current, productFieldKind(field))) return;
    changes[field] = next;
    base[field] = baseValue ?? null;
  };
  diff("title", form.name.trim(), row.title);
  diff("barcodes", barcodes, row.barcodes);
  // The form shows the till price (pos_price, else the online price): only a real change becomes pos_price.
  diff("pos_price", form.price, row.price, row.pos_price ?? null);
  if (form.onlinePrice && form.onlinePrice > 0) diff("online_price", form.onlinePrice, row.online_price ?? row.price);
  diff("min_stock", form.minStock, row.min_stock);
  diff("category", form.category, row.category);
  diff("sale_unit", form.unit.toLowerCase(), row.sale_unit);
  diff("image", form.image, row.image);
  diff("production_date", form.productionDate, row.production_date ?? null);
  diff("expiry_date", form.expiryDate, row.expiry_date ?? null);
  // Carton and levels: undefined = the form did not carry the field (keep what is stored); null / [] = cleared.
  const orNull = (n: number | null | undefined) => (n != null && Number.isFinite(n) && n > 0 ? roundMoney(n) : null);
  if (form.packQty !== undefined) diff("pack_qty", form.packQty != null && form.packQty > 0 ? round3(form.packQty) : null, row.pack_qty ?? null);
  if (form.packPrice !== undefined) diff("pack_price", orNull(form.packPrice), row.pack_price ?? null);
  if (form.price2 !== undefined) diff("price_2", orNull(form.price2), row.price_2 ?? null);
  if (form.price3 !== undefined) diff("price_3", orNull(form.price3), row.price_3 ?? null);
  if (form.packBarcodes !== undefined) diff("pack_barcodes", clean(form.packBarcodes), row.pack_barcodes ?? []);
  if (!Object.keys(changes).length) return { success: true, id: row.id, noop: true };

  // What this PC shows meanwhile. An online price is a SUGGESTION until Blink accepts it.
  const patch: Record<string, unknown> = { updated_at: i.now.toISOString() };
  if ("title" in changes) patch.title = changes.title;
  if ("barcodes" in changes) patch.barcodes = barcodes;
  if ("pos_price" in changes) {
    patch.pos_price = form.price;
    patch.price = form.price;
  }
  if ("online_price" in changes) {
    patch.suggested_price = form.onlinePrice;
    patch.suggestion_status = "pending";
  }
  if ("min_stock" in changes) patch.min_stock = form.minStock;
  if ("category" in changes) patch.category = form.category;
  if ("sale_unit" in changes) patch.sale_unit = form.unit.toLowerCase();
  if ("image" in changes) {
    patch.image = form.image;
    patch.photos = form.image ? [form.image] : [];
  }
  if ("production_date" in changes) patch.production_date = form.productionDate;
  if ("expiry_date" in changes) patch.expiry_date = form.expiryDate;
  for (const f of ["pack_qty", "pack_price", "price_2", "price_3", "pack_barcodes"]) if (f in changes) patch[f] = changes[f];
  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, (toRecord(row)[k] ?? null) as unknown]));

  const newCategory = "category" in changes && !!form.category && !i.categoryKnown;
  const effect: UndoPlan = {
    patches: [{ table: "products", id: row.id, fields: patch }],
    ...(newCategory ? { puts: [{ table: "categories", row: toRecord({ id: form.category, name: form.category, product_count: 0 } satisfies LocalCategory) }] } : {}),
  };
  const undo: UndoPlan = {
    patches: [{ table: "products", id: row.id, fields: before }],
    ...(newCategory ? { deletes: [{ table: "categories", id: form.category }] } : {}),
  };
  return { success: true, id: row.id, payload: { product_id: row.id, base: base as ProductFieldValues, changes: changes as ProductFieldValues }, effect, undo };
}

export type BuiltDelete = { success: true; payload: ProductDeletePayload; effect: UndoPlan; undo: UndoPlan };

/**
 * One product delete: the fields the till knew go with it; the product, its cost row and (when their ids are
 * passed) its batches and movements leave this PC. On undo the product and cost row return and the cost
 * tables are refetched (their ids are not kept).
 */
export function buildProductDelete(i: { row: LocalProductFull; cost?: LocalProductCost; who: Who; batchIds?: string[]; movementIds?: string[] }): BuiltDelete | SaveFailure {
  if (!canWriteCatalog(i.who.role)) return forbidden;
  const { row } = i;
  const effect: UndoPlan = {
    deletes: [
      { table: "products", id: row.id },
      { table: "product_costs", id: row.id },
      ...(i.batchIds ?? []).map((id) => ({ table: "stock_batches", id })),
      ...(i.movementIds ?? []).map((id) => ({ table: "stock_movements", id })),
    ],
  };
  const undo: UndoPlan = {
    puts: [{ table: "products", row: toRecord(row) }, ...(i.cost ? [{ table: "product_costs", row: toRecord(i.cost) }] : [])],
    resetMeta: ["costsCursor"],
  };
  return { success: true, payload: { product_id: row.id, base: editableFields(row) }, effect, undo };
}

// ─── Stock ──────────────────────────────────────────────────────────────

export type BuiltAdjust = { data: { stock: number }; payload: StockAdjustPayload; effect: UndoPlan; undo: UndoPlan };

/**
 * A stock change by a difference (in / out). Only the known keys are copied, and the result must pass the
 * server's strict schema (minus the id check), so "set stock to 12" cannot be queued.
 */
export function buildStockAdjust(i: { row: LocalProductFull | undefined; body: StockAdjustBody; who: Who }): BuiltAdjust | { error: "forbidden" | "product_not_found" | "invalid_quantity" } {
  if (!canAdjustStock(i.who.role)) return { error: "forbidden" };
  if (!i.row) return { error: "product_not_found" };
  const b = i.body;
  const common = { product_id: i.row.id, qty: b.qty, sub_reason: b.sub_reason, ...(b.note ? { note: b.note } : {}) };
  const payload = (b.direction === "in"
    ? { ...common, direction: "in", ...(b.unit_cost ? { unit_cost: b.unit_cost } : {}), ...(b.expiry_date ? { expiry_date: b.expiry_date } : {}) }
    : { ...common, direction: "out" }) as StockAdjustPayload;
  // The id is the row's own (a client uuid or a server uuid); only the shape of the rest is checked here.
  const shape = stockAdjustSchema.safeParse({ ...payload, product_id: "00000000-0000-4000-8000-000000000000" });
  if (!shape.success || !Number.isFinite(b.qty)) return { error: "invalid_quantity" };
  const delta = round3(b.direction === "in" ? b.qty : -b.qty);
  return {
    data: { stock: round3(i.row.stock + delta) },
    payload,
    effect: { stock: [{ productId: i.row.id, delta }] },
    undo: { stock: [{ productId: i.row.id, delta: -delta }] },
  };
}

// ─── Categories ─────────────────────────────────────────────────────────

export type BuiltCategorySave = { success: true; id: string; payload: CategorySavePayload; effect: UndoPlan; undo: UndoPlan };

export function buildCategorySave(i: { categories: LocalCategory[]; products: LocalProductFull[]; input: { name: string; renameFrom?: string }; who: Who }): BuiltCategorySave | SaveFailure {
  if (!canWriteCatalog(i.who.role)) return forbidden;
  const name = i.input.name.trim();
  const { renameFrom } = i.input;
  if (i.categories.some((c) => sameName(c.name, name) && c.name !== renameFrom)) return { success: false, code: "name_taken", field: "name" };
  const from = renameFrom ? i.categories.find((c) => c.name === renameFrom) : undefined;
  if (renameFrom && !from) return { success: false, code: "category_not_found" };
  const moved = from && from.name !== name ? i.products.filter((p) => p.category === from.name) : [];
  const created: LocalCategory = { id: name, name, product_count: from?.product_count ?? 0 };
  const effect: UndoPlan = {
    deletes: from ? [{ table: "categories", id: from.name }] : [],
    puts: [{ table: "categories", row: toRecord(created) }],
    patches: moved.map((p) => ({ table: "products", id: p.id, fields: { category: name } })),
  };
  const undo: UndoPlan = {
    deletes: [{ table: "categories", id: name }],
    puts: from ? [{ table: "categories", row: toRecord(from) }] : [],
    patches: moved.map((p) => ({ table: "products", id: p.id, fields: { category: from!.name } })),
  };
  return { success: true, id: name, payload: { name, ...(renameFrom ? { rename_from: renameFrom } : {}) }, effect, undo };
}

export type BuiltCategoryDelete = { success: true; payload: CategoryDeletePayload; effect: UndoPlan; undo: UndoPlan };

/** Products in a removed category become uncategorised (as online). */
export function buildCategoryDelete(i: { categories: LocalCategory[]; products: LocalProductFull[]; name: string; who: Who }): BuiltCategoryDelete | SaveFailure {
  if (!canWriteCatalog(i.who.role)) return forbidden;
  const cat = i.categories.find((c) => c.name === i.name);
  if (!cat) return { success: false, code: "category_not_found" };
  const moved = i.products.filter((p) => p.category === i.name);
  return {
    success: true,
    payload: { name: i.name },
    effect: { deletes: [{ table: "categories", id: i.name }], patches: moved.map((p) => ({ table: "products", id: p.id, fields: { category: "" } })) },
    undo: { puts: [{ table: "categories", row: toRecord(cat) }], patches: moved.map((p) => ({ table: "products", id: p.id, fields: { category: i.name } })) },
  };
}
