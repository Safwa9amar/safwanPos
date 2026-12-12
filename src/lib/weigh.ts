import { lineTotal } from "@/lib/cart-math";
import { roundMoney } from "@/lib/money";

/** The quantity limits the server accepts (same numbers as `SALE_LIMITS` in `offline/sale.ts`). */
const MIN_QUANTITY = 0.001;
const MAX_QUANTITY = 999_999;

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** Whether `quantity` (already rounded to 3 decimals) is one the server accepts. */
export function isValidQuantity(quantity: number | null): quantity is number {
  return quantity !== null && Number.isFinite(quantity) && quantity >= MIN_QUANTITY && quantity <= MAX_QUANTITY;
}

/** A typed weight, kept to 3 decimals; null when empty, not a number, or outside what the server accepts. */
export function parseWeight(raw: string): number | null {
  if (raw.trim() === "") return null;
  const v = round3(parseFloat(raw));
  return isValidQuantity(v) ? v : null;
}

/** A typed money amount; null when empty, not a number or not positive. */
export function parseAmount(raw: string): number | null {
  if (raw.trim() === "") return null;
  const v = roundMoney(parseFloat(raw));
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** How much to weigh for `amount` money at `price` per unit, to 3 decimals. Null with no price or no amount. May be out of range: check with `isValidQuantity`. */
export function quantityForAmount(price: number, amount: number): number | null {
  if (!(price > 0) || !Number.isFinite(price) || !(amount > 0) || !Number.isFinite(amount)) return null;
  return round3(amount / price);
}

/** What the customer is really charged for `quantity` at `price` (the till's line total). */
export function amountForQuantity(price: number, quantity: number): number {
  return lineTotal(price, quantity);
}

/** A number for a text field: at most `max` decimals, no trailing zeros. */
export function toFieldText(n: number, max: number): string {
  return String(Number(n.toFixed(max)));
}
