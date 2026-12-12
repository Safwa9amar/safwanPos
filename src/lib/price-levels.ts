import { roundMoney } from "@/lib/money";
import type { CartItem } from "@/types";

/**
 * Price levels: 1 = retail (the till price), 2 = semi-wholesale (`price_2`), 3 = wholesale (`price_3`). The level is a switch of
 * the whole cart. A product with a price for the active level is charged it, sent as a typed price (`manual: "override"`) whose
 * `list_price` is the retail price; a product without one keeps the retail price. They are the owner's list prices, so this does
 * not go through the line-price permission.
 */
export type PriceLevel = 1 | 2 | 3;
export const PRICE_LEVELS: readonly PriceLevel[] = [1, 2, 3];

type Leveled = { price: number; price2?: number | null; price3?: number | null };

const positive = (n: number | null | undefined): n is number => n != null && Number.isFinite(n) && n > 0;

/** The product's price at `level`, or null (retail, or no price set for that level). */
export function levelPrice(p: Leveled, level: PriceLevel): number | null {
  const v = level === 2 ? p.price2 : level === 3 ? p.price3 : null;
  return positive(v) ? roundMoney(v) : null;
}

/** True when at least one product of the till has a level 2 or 3 price (otherwise the switch stays hidden). */
export const anyPriceLevels = (products: readonly Leveled[]): boolean => products.some((p) => positive(p.price2) || positive(p.price3));

/** A plain line: no level, no hand price. */
export function stripLevel(item: CartItem): CartItem {
  const { level, listPrice, manual, ...rest } = item;
  void level;
  void listPrice;
  void manual;
  return { ...rest, price: roundMoney(item.listPrice ?? item.price) };
}

/**
 * The line as it should be at `level`, given the product's current prices. Hand-priced lines (a discount or typed price), carton
 * lines and packs are left alone. A level line whose product has no price for the level goes back to retail; a line whose level
 * price equals retail carries no marker (nothing to say).
 */
export function itemAtLevel(item: CartItem, product: Leveled | undefined, level: PriceLevel): CartItem {
  if (item.packId || item.carton) return item;
  if (item.manual && !item.level) return item;
  const retail = product ? roundMoney(product.price) : roundMoney(item.listPrice ?? item.price);
  const lp = product ? levelPrice(product, level) : null;
  const base = item.level ? stripLevel(item) : item;
  if (lp === null || lp === retail) return item.level ? { ...base, price: retail } : item;
  return { ...base, price: lp, listPrice: retail, manual: "override", level: level as 2 | 3 };
}

/** Re-prices every line for a newly chosen level (`find` looks the product up by id). */
export function applyLevel(items: readonly CartItem[], level: PriceLevel, find: (productId: string) => Leveled | undefined): CartItem[] {
  return items.map((item) => itemAtLevel(item, find(item.productId), level));
}
