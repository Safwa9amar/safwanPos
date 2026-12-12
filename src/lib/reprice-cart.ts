import { cartonOf, cartonUnitPrice, cartonUnits } from "@/lib/carton";
import { roundMoney } from "@/lib/money";
import { levelPrice } from "@/lib/price-levels";
import type { CartItem } from "@/types";

/** What the till knows of a product today (the local row). */
type TodayProduct = { price: number; price_2?: number | null; price_3?: number | null; pack_qty?: number | null; pack_price?: number | null };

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
  products: ReadonlyMap<string, TodayProduct>,
  packs: ReadonlyMap<string, { price: number }>
): { items: CartItem[]; changes: PriceChange[] } {
  const changes: PriceChange[] = [];
  const next: CartItem[] = [];
  for (const item of items) {
    const current: TodayProduct | undefined = item.packId ? packs.get(item.packId) : products.get(item.productId);
    if (!current) {
      changes.push({ name: item.name, oldPrice: item.price, newPrice: null });
      continue;
    }
    if (item.carton && !item.packId) {
      // A carton stays a carton: refreshed from today's carton price / size. A product that lost its carton becomes a normal line at the list price.
      const today = cartonOf({ packQty: current.pack_qty, packPrice: current.pack_price });
      if (!today) {
        const { carton, listPrice, manual, level, ...plain } = item;
        void carton;
        void listPrice;
        void manual;
        void level;
        changes.push({ name: item.name, oldPrice: item.price, newPrice: current.price });
        next.push({ ...plain, price: current.price });
        continue;
      }
      const unit = cartonUnitPrice(today.price, today.qty);
      const cartons = item.quantity / item.carton.qty;
      const quantity = cartonUnits(today, cartons);
      if (roundMoney(item.price) !== unit || item.carton.qty !== today.qty) changes.push({ name: item.name, oldPrice: item.price, newPrice: unit });
      next.push({ ...item, price: unit, quantity, listPrice: current.price, manual: "override", carton: { qty: today.qty, price: unit } });
      continue;
    }
    if (item.level && !item.packId) {
      // A price-level line follows today's level price. Without one it goes back to the retail price.
      const lp = levelPrice({ price: current.price, price2: current.price_2, price3: current.price_3 }, item.level);
      const { level, listPrice, manual, ...plain } = item;
      void level;
      void listPrice;
      void manual;
      const retail = roundMoney(current.price);
      if (lp === null || lp === retail) {
        if (roundMoney(item.price) !== retail) changes.push({ name: item.name, oldPrice: item.price, newPrice: current.price });
        next.push({ ...plain, price: current.price });
      } else {
        if (roundMoney(item.price) !== lp) changes.push({ name: item.name, oldPrice: item.price, newPrice: lp });
        const same = roundMoney(item.price) === lp && item.listPrice !== undefined && roundMoney(item.listPrice) === retail && item.manual === "override";
        next.push(same ? item : { ...item, price: lp, listPrice: current.price, manual: "override" });
      }
      continue;
    }
    if (item.manual && !item.packId) {
      // A price the cashier set on purpose stays what it was charged; only its list price is refreshed. A discounted line whose
      // list price fell BELOW the charged price loses the change (the customer must not pay more than today's price).
      const today = roundMoney(current.price);
      const charged = roundMoney(item.price);
      const { listPrice, manual, ...plain } = item;
      void listPrice;
      void manual;
      if (item.manual === "discount" && today < charged) {
        changes.push({ name: item.name, oldPrice: item.price, newPrice: current.price });
        next.push({ ...plain, price: current.price });
      } else if (today === charged) {
        // Today's price IS the charged price: nothing left to mark.
        next.push(plain);
      } else if (item.listPrice !== undefined && roundMoney(item.listPrice) === today) {
        next.push(item);
      } else {
        next.push({ ...item, listPrice: current.price });
      }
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
