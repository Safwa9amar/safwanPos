// Quick-sell basket: the pure decisions behind typing `3 * coca + 10 chips` in the search palette or the till's scan box
// (which product each typed item means, what Tab and Enter do, the `?sell=` deep link). No React, so it is unit-tested.
import { basketTextWithout, MAX_BASKET_ITEMS, quickSellQuantity, type QuickBasket, type QuickBasketItem } from "@/lib/quick-sell";
import { SALE_LIMITS } from "@/lib/offline/sale";
import { smartFind, type Findable } from "@/lib/smart-find";

export interface BasketProduct extends Findable {
  id: string;
  unit: string;
}

export interface BasketLine {
  productId: string;
  quantity: number;
}

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** The same product twice becomes one line (quantities add up), first-seen order kept. */
export function mergeLines(lines: readonly BasketLine[]): BasketLine[] {
  const out = new Map<string, number>();
  for (const l of lines) out.set(l.productId, Math.min(round3((out.get(l.productId) ?? 0) + l.quantity), SALE_LIMITS.maxQuantity));
  return [...out].map(([productId, quantity]) => ({ productId, quantity }));
}

/** `/pos?sell=<id>:<qty>,<id>:<qty>` (ids are encoded). Null when there is no line. */
export function quickBasketHref(lines: readonly BasketLine[]): string | null {
  const merged = mergeLines(lines);
  if (merged.length === 0) return null;
  return `/pos?sell=${merged.map((l) => `${encodeURIComponent(l.productId)}:${l.quantity}`).join(",")}`;
}

const ID_RE = /^[\w.-]{1,64}$/;
const validQty = (q: number) => Number.isFinite(q) && q >= SALE_LIMITS.minQuantity && q <= SALE_LIMITS.maxQuantity;

/** The lines of a `sell` deep link: `<id>:<qty>,<id>:<qty>` or the older `sell=<id>&qty=<n>` (qty defaults to 1). Bad entries are ignored. */
export function parseSellParam(sell: string | null | undefined, qty?: string | null): BasketLine[] {
  if (!sell) return [];
  const lines: BasketLine[] = [];
  if (sell.includes(":") || sell.includes(",")) {
    for (const part of sell.split(",").slice(0, MAX_BASKET_ITEMS)) {
      const i = part.lastIndexOf(":");
      const id = (i < 0 ? part : part.slice(0, i)).trim();
      const q = i < 0 ? 1 : Number(part.slice(i + 1));
      if (ID_RE.test(id) && validQty(q)) lines.push({ productId: id, quantity: round3(q) });
    }
  } else {
    const q = qty === undefined || qty === null || qty === "" ? 1 : Number(qty);
    if (ID_RE.test(sell) && validQty(q)) lines.push({ productId: sell, quantity: round3(q) });
  }
  return mergeLines(lines);
}

/** The products matching one typed item, best first. */
export function matchesFor<P extends BasketProduct>(item: QuickBasketItem, products: readonly P[], limit = 5): P[] {
  return smartFind(products as P[], item.term, (p) => p, limit);
}

export interface ResolvedItem<P> {
  index: number;
  item: QuickBasketItem;
  product: P | null;
  quantity: number;
}

/**
 * Which product each typed item means. The last item (the one being typed) uses `highlightedId` when that product matches it,
 * otherwise (and for every other item) the best match.
 */
export function resolveItems<P extends BasketProduct>(basket: QuickBasket, products: readonly P[], highlightedId?: string | null): ResolvedItem<P>[] {
  return basket.items.map((item, index) => {
    const found = matchesFor(item, products, 5);
    const picked = index === basket.items.length - 1 && highlightedId ? found.find((p) => p.id === highlightedId) ?? found[0] : found[0];
    return { index, item, product: picked ?? null, quantity: picked ? quickSellQuantity(item.quantity, picked.unit) : item.quantity };
  });
}

export type TabPlan<P> =
  | { kind: "add"; product: P; quantity: number; rest: string }
  | { kind: "missing"; term: string };

/**
 * Tab: with one item typed, add the highlighted match of it; with several, add the FIRST item's best match and move on. `rest` is the
 * input text left after the item is taken out. Null when there is no item.
 */
export function planTab<P extends BasketProduct>(basket: QuickBasket | null, products: readonly P[], highlightedId?: string | null): TabPlan<P> | null {
  if (!basket) return null;
  const r = resolveItems(basket, products, basket.items.length === 1 ? highlightedId : null)[0];
  if (!r.product) return { kind: "missing", term: r.item.term };
  return { kind: "add", product: r.product, quantity: r.quantity, rest: basketTextWithout(basket, 0) };
}

export interface EnterPlan<P> {
  /** Items that found a product (merged by product). */
  added: { product: P; quantity: number }[];
  /** The terms with no match. */
  missing: string[];
  /** The input text that remains: the items with no match (and an unfinished tail). */
  rest: string;
}

/** Enter: every typed item by its best match (the last by the highlighted one). */
export function planEnter<P extends BasketProduct>(basket: QuickBasket | null, products: readonly P[], highlightedId?: string | null): EnterPlan<P> {
  if (!basket) return { added: [], missing: [], rest: "" };
  const resolved = resolveItems(basket, products, highlightedId);
  const byId = new Map<string, { product: P; quantity: number }>();
  for (const r of resolved) {
    if (!r.product) continue;
    const cur = byId.get(r.product.id);
    byId.set(r.product.id, { product: r.product, quantity: Math.min(round3((cur?.quantity ?? 0) + r.quantity), SALE_LIMITS.maxQuantity) });
  }
  const unresolved = resolved.filter((r) => !r.product);
  const parts = unresolved.map((r) => r.item.raw);
  if (basket.tail) parts.push(basket.tail);
  return { added: [...byId.values()], missing: unresolved.map((r) => r.item.term), rest: parts.join(" + ") };
}

/* ------------------------------------------------------------------ palette chips */

export interface BasketChip {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  unit: string;
}

/** Adds a chip; the same product merges into the existing one. */
export function addChip(chips: readonly BasketChip[], chip: BasketChip): BasketChip[] {
  if (chips.some((c) => c.productId === chip.productId)) {
    return chips.map((c) => (c.productId === chip.productId ? { ...c, quantity: Math.min(round3(c.quantity + chip.quantity), SALE_LIMITS.maxQuantity) } : c));
  }
  return [...chips, chip];
}

export function chipsTotal(chips: readonly BasketChip[]): number {
  return Math.round((chips.reduce((s, c) => s + c.quantity * c.unitPrice, 0) + Number.EPSILON) * 100) / 100;
}
