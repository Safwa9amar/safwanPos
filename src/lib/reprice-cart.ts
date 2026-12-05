import { roundMoney } from "@/lib/money";
import type { CartItem } from "@/types";

export interface PriceChange {
  name: string;
  oldPrice: number;
  /** null = the product / pack no longer exists on this till (the line was removed). */
  newPrice: number | null;
}

/**
 * Compares a cart with the till's current catalog. A parked cart can wait for hours: before it sells, every
 * line must carry today's price. Changed lines get the new price, vanished ones are removed; the cashier
 * then checks the new total and confirms again.
 */
export function repriceCart(
  items: CartItem[],
  products: ReadonlyMap<string, { price: number }>,
  packs: ReadonlyMap<string, { price: number }>
): { items: CartItem[]; changes: PriceChange[] } {
  const changes: PriceChange[] = [];
  const next: CartItem[] = [];
  for (const item of items) {
    const current = item.packId ? packs.get(item.packId) : products.get(item.productId);
    if (!current) {
      changes.push({ name: item.name, oldPrice: item.price, newPrice: null });
      continue;
    }
    if (roundMoney(current.price) !== roundMoney(item.price)) {
      changes.push({ name: item.name, oldPrice: item.price, newPrice: current.price });
      next.push({ ...item, price: current.price });
    } else {
      next.push(item);
    }
  }
  return { items: next, changes };
}
