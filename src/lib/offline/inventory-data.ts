import type { PosLocalDb } from "@/lib/offline/db";
import { toProduct, type ApiProduct, type Category, type ProductWithCategoryAndBarcodes } from "@/lib/blink/types/catalog";
import type { ProductStock, StockBatch, StockMovement } from "@/lib/blink/types/inventory";
import { marginPct } from "@/lib/inventory";
import { opMovements } from "@/lib/offline/op-links";
import type { LocalBatch, LocalCategory, LocalMovement, LocalProductCost, LocalProductFull, PendingOpLike, WaitingMovement } from "@/lib/offline/stock-types";

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/**
 * Local product (+ its cost row, owner/manager only) -> the view model the inventory screens already use.
 * `showCost` false hides every cost field whatever is in the local tables.
 */
export function localToInventoryProduct(p: LocalProductFull, cost: LocalProductCost | undefined, storeId: string, showCost: boolean): ProductWithCategoryAndBarcodes {
  const last = showCost ? (cost?.last_cost ?? null) : null;
  const avg = showCost ? (cost?.avg_cost ?? null) : null;
  const api: ApiProduct = {
    id: p.id,
    title: p.title,
    description: p.description ?? null,
    image: p.image,
    photos: p.photos ?? (p.image ? [p.image] : []),
    brand: p.brand ?? "",
    category: p.category,
    barcodes: p.barcodes,
    price: p.price,
    pos_price: p.pos_price ?? null,
    pack_qty: p.pack_qty ?? null,
    pack_price: p.pack_price ?? null,
    price_2: p.price_2 ?? null,
    price_3: p.price_3 ?? null,
    pack_barcodes: p.pack_barcodes ?? [],
    online_price: p.online_price ?? p.price,
    cost_price: last,
    stock: p.stock,
    min_stock: p.min_stock,
    sale_unit: p.sale_unit,
    production_date: p.production_date ?? null,
    expiry_date: p.expiry_date ?? null,
    is_available: p.is_available ?? true,
    review_status: (p.review_status ?? "approved") as ApiProduct["review_status"],
    review_note: p.review_note ?? null,
    suggested_price: p.suggested_price ?? null,
    blink_price: p.blink_price ?? null,
    suggestion_status: (p.suggestion_status ?? null) as ApiProduct["suggestion_status"],
    library_product_id: p.library_product_id ?? null,
    avg_cost: avg,
    last_cost: last,
    margin_pct: showCost ? marginPct(p.price, avg ?? last) : null,
    owed: Math.max(0, -p.stock),
    unknown_cost_qty: showCost ? (cost?.unknown_qty ?? 0) : 0,
    next_expiry: showCost ? (cost?.next_expiry ?? null) : null,
    created_at: p.created_at ?? p.updated_at,
    updated_at: p.updated_at,
  };
  return toProduct(api, storeId);
}

/** Stored categories (menu order, empty ones too) with counts from the local products, plus names only products use. */
export function inventoryCategories(stored: LocalCategory[], products: LocalProductFull[]): Category[] {
  const counts = new Map<string, number>();
  for (const p of products) if (p.category) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  const names = new Set<string>([...stored.map((c) => c.name), ...counts.keys()]);
  return [...names].sort((a, b) => a.localeCompare(b)).map((name) => ({ id: name, name, productCount: counts.get(name) ?? 0 }));
}

export interface ProductStockInput {
  product: LocalProductFull;
  /** Owner / manager only; undefined for anyone else. */
  cost: LocalProductCost | undefined;
  batches: LocalBatch[];
  movements: LocalMovement[];
  /** Waiting operations (any kind), oldest first. */
  waiting: PendingOpLike[];
  /** Filter of the history by reason. */
  reason?: string;
  /** false = the acting role cannot see costs: no averages, values, batch prices or movement costs (default true). */
  showCost?: boolean;
}

/**
 * `GET /pos/catalog/products/{id}/stock`, answered from the local rows (owner / manager). Open batches come
 * first, first-expiry-first-out; waiting changes are listed too (flagged), newest first. The product's stock
 * already includes them, so their before/after are worked back from it.
 */
export function buildProductStock(i: ProductStockInput): ProductStock {
  const { product, reason } = i;
  const showCost = i.showCost !== false;
  const cost = showCost ? i.cost : undefined;
  const noCost = <T extends object>(o: T, patch: Partial<T>): T => (showCost ? o : { ...o, ...patch });
  const open = i.batches
    .filter((b) => b.remaining_qty > 0)
    .sort((a, b) => (a.expiry_date ?? "9999").localeCompare(b.expiry_date ?? "9999") || a.received_at.localeCompare(b.received_at));
  const empty = i.batches
    .filter((b) => b.remaining_qty === 0)
    .sort((a, b) => b.received_at.localeCompare(a.received_at))
    .slice(0, 20);

  const waiting: WaitingMovement[] = [];
  let running = product.stock;
  for (const op of [...i.waiting].reverse()) {
    for (const m of opMovements(op.kind, op.payload, product.id)) {
      const before = round3(running - m.qty);
      waiting.push({
        id: op.opId, qty_change: m.qty, qty_before: before, qty_after: running, reason: m.reason, sub_reason: m.sub_reason,
        ref_type: null, ref_id: null, uncosted_qty: 0, unknown_cost_qty: 0, cost_total: 0, reversed_at: null, note: m.note,
        staff_id: op.staffId ?? null, staff_name: null, created_at: op.occurredAt ?? "", waiting: true,
      });
      running = before;
    }
  }
  const sent = i.movements.filter((m) => !reason || m.reason === reason).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 200);
  const shownWaiting = waiting.filter((m) => !reason || m.reason === reason);
  return {
    stock: product.stock,
    owed: Math.max(0, -product.stock),
    avg_cost: cost?.avg_cost ?? null,
    last_cost: cost?.last_cost ?? null,
    value_at_cost: cost?.value_at_cost ?? 0,
    unknown_qty: cost?.unknown_qty ?? 0,
    batches: [...open, ...empty].map((b) => noCost(b, { unit_cost: null })) as StockBatch[],
    movements: [...shownWaiting, ...sent].map((m) => noCost(m, { cost_total: 0, uncosted_qty: 0, unknown_cost_qty: 0 })) as StockMovement[],
  };
}

/** `GET /pos/catalog/products/{id}/stock`, answered from this PC (owner / manager). Waiting operations are listed too. */
export async function loadProductStock(db: PosLocalDb, productId: string, reason?: string, showCost = true): Promise<ProductStock | null> {
  const product = await db.products.get(productId);
  if (!product) return null;
  const [cost, batches, movements, waiting] = await Promise.all([
    showCost ? db.product_costs.get(productId) : Promise.resolve(undefined),
    db.stock_batches.where("product_id").equals(productId).toArray(),
    db.stock_movements.where("product_id").equals(productId).toArray(),
    db.outbox.where("status").equals("pending").sortBy("seq"),
  ]);
  return buildProductStock({ product, cost, batches, movements, waiting, reason, showCost });
}
