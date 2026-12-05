import type { ApiPurchaseOrder } from "@/lib/blink/types/suppliers";
import type { PurchaseLookup, PurchaseProduct, PurchaseSource, UsualProduct } from "@/lib/blink/types/purchase-order";
import { normalizeSearch } from "@/lib/search-normalize";
import type { LocalProductCost, LocalProductFull } from "@/lib/offline/stock-types";

/*
 * The new-purchase-order screen's lookups answered from this PC (plan Task B8). The online versions are server
 * side and also search the Blink Library; offline there is no library (the Library tab is online only), so
 * "All" and "Mine" are both the local catalog. The line's starting cost is not decided here: the screen model
 * `lib/purchase-order/model.ts` already does `startingCost(p) = lastCost ?? costPrice ?? 0`, and these mappers
 * fill `lastCost` (this supplier's last cost on the local order history) and `costPrice` (the held cost row, else
 * the last cost on any order) so that rule gives: last cost from the supplier, else the product's cost, else 0.
 * Cancelled orders never count.
 */

const norm = (s: string) => normalizeSearch(s);

/** A product with one of its barcodes equal to the (trimmed) code. */
export const findByCode = (products: LocalProductFull[], code: string): LocalProductFull | undefined => {
  const c = code.trim();
  return c ? products.find((p) => p.barcodes.includes(c)) : undefined;
};

/** Ranked search: name starts with, a word starts with, name contains, then brand / barcode. Empty query: the catalog by name. */
export function searchLocal(products: LocalProductFull[], query: string, limit = 30): LocalProductFull[] {
  const q = norm(query);
  if (!q) return [...products].sort((a, b) => a.title.localeCompare(b.title)).slice(0, limit);
  const scored: [number, LocalProductFull][] = [];
  for (const p of products) {
    const name = norm(p.title);
    const hit = name.startsWith(q) ? 0 : name.split(" ").some((w) => w.startsWith(q)) ? 1 : name.includes(q) ? 2 : norm(p.brand ?? "").includes(q) || p.barcodes.some((b) => b.includes(query.trim())) ? 3 : -1;
    if (hit >= 0) scored.push([hit, p]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].title.localeCompare(b[1].title)).slice(0, limit).map(([, p]) => p);
}

/** Products at or below their alert level (and with an alert level), emptiest first. */
export const lowStock = (products: LocalProductFull[], limit = 12): LocalProductFull[] =>
  products.filter((p) => p.min_stock > 0 && p.stock <= p.min_stock).sort((a, b) => a.stock - b.stock || a.title.localeCompare(b.title)).slice(0, limit);

/** What a supplier is usually asked for: times ordered, the last quantity and the last cost (cancelled orders ignored). */
export function usualProducts(orders: ApiPurchaseOrder[], supplierId: string) {
  const by = new Map<string, { times: number; at: string; qty: number; cost: number }>();
  for (const o of orders) {
    if (o.supplier_id !== supplierId || o.status === "cancelled") continue;
    for (const i of o.items) {
      if (!i.product_id) continue;
      const cur = by.get(i.product_id);
      const newer = !cur || o.order_date >= cur.at;
      by.set(i.product_id, { times: (cur?.times ?? 0) + 1, at: newer ? o.order_date : cur.at, qty: newer ? Number(i.quantity) : cur.qty, cost: newer ? Number(i.cost_price) : cur.cost });
    }
  }
  return [...by.entries()]
    .sort((a, b) => b[1].times - a[1].times || b[1].at.localeCompare(a[1].at))
    .map(([productId, v]) => ({ productId, times: v.times, lastQty: v.qty, lastCost: v.cost, lastBoughtAt: v.at }));
}

export interface PurchaseCtx {
  products: LocalProductFull[];
  /** Held only while an owner / manager acts; empty otherwise. */
  costs: LocalProductCost[];
  orders: ApiPurchaseOrder[];
  /** The supplier the order is for; null before one is chosen. */
  supplierId: string | null;
}

type Seen = { at: string; cost: number };

/** The last cost per product on the order history: from any supplier, and from the chosen one. */
function costHistory(orders: ApiPurchaseOrder[], supplierId: string | null) {
  const any = new Map<string, Seen>();
  const mine = new Map<string, Seen>();
  const keep = (m: Map<string, Seen>, id: string, at: string, cost: number) => {
    const seen = m.get(id);
    if (!seen || at > seen.at) m.set(id, { at, cost });
  };
  for (const o of orders) {
    if (o.status === "cancelled") continue;
    for (const i of o.items) {
      if (!i.product_id) continue;
      keep(any, i.product_id, o.order_date, Number(i.cost_price));
      if (supplierId && o.supplier_id === supplierId) keep(mine, i.product_id, o.order_date, Number(i.cost_price));
    }
  }
  return { any, mine };
}

function mapper(ctx: PurchaseCtx) {
  const held = new Map(ctx.costs.map((c) => [c.id, c.last_cost]));
  const { any, mine } = costHistory(ctx.orders, ctx.supplierId);
  return (p: LocalProductFull): PurchaseProduct => {
    const ours = mine.get(p.id);
    return {
      id: p.id,
      name: p.title,
      image: p.image || null,
      barcode: p.barcodes[0] || null,
      stock: p.stock,
      minStock: p.min_stock > 0 ? p.min_stock : null,
      unit: p.sale_unit,
      costPrice: held.get(p.id) ?? any.get(p.id)?.cost ?? null,
      posPrice: p.pos_price ?? p.price,
      lastCost: ours?.cost ?? null,
      lastBoughtAt: ours ? new Date(ours.at) : null,
    };
  };
}

/** The product list for a tab and query. Library is online only (empty here). */
export function localPurchaseProducts(ctx: PurchaseCtx & { query: string; tab: PurchaseSource; limit?: number }): PurchaseProduct[] {
  const map = mapper(ctx);
  if (ctx.tab === "library") return [];
  if (ctx.tab === "low") {
    const q = norm(ctx.query);
    return lowStock(q ? searchLocal(ctx.products, ctx.query, ctx.products.length) : ctx.products, ctx.limit ?? 12).map(map);
  }
  return searchLocal(ctx.products, ctx.query, ctx.limit ?? 30).map(map);
}

/** A scanned code: a local product, or none (online, the screen may still ask the server for a Library match). */
export function lookupLocalBarcode(ctx: PurchaseCtx & { code: string }): PurchaseLookup {
  const p = findByCode(ctx.products, ctx.code);
  return p ? { kind: "product", product: mapper(ctx)(p) } : { kind: "none", code: ctx.code };
}

/** "Usually from this supplier": the order history joined with the local products (a deleted product drops out). */
export function usualList(ctx: PurchaseCtx & { supplierId: string }): UsualProduct[] {
  const map = mapper(ctx);
  const byId = new Map(ctx.products.map((p) => [p.id, p]));
  return usualProducts(ctx.orders, ctx.supplierId).flatMap((u) => {
    const p = byId.get(u.productId);
    return p ? [{ ...map(p), times: u.times, lastQty: u.lastQty }] : [];
  });
}
