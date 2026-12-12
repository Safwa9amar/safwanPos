import { roundMoney } from "@/lib/money";
import { lineTotal } from "@/lib/cart-math";
import type { PermSubject } from "@/lib/permissions";
import type { TillSettings } from "@/lib/till-settings";
import type { CartItem } from "@/types";

/**
 * Changing a line's price at the till: who may, how far, and what the cart line looks like afterwards.
 * Owner and manager always may (any price from 0 up); a cashier only when the store allows it (`priceEdit === "everyone"`),
 * never above the list price and never below `list x (1 - max%)`.
 */
export type TillRole = "owner" | "manager" | "cashier" | "repair" | null | undefined;
/** A bare role (its defaults) or the acting user with their stored permission overrides. */
export type TillActor = TillRole | PermSubject;

const roleOf = (actor: TillActor): TillRole => (actor && typeof actor === "object" ? (actor.posRole as TillRole) : actor);

/**
 * The `till_discount` permission: an explicit override of it wins; otherwise the owner and managers may, a cashier only when the
 * store allows it (`priceEdit === "everyone"`), and a repair member never.
 */
export function canChangeLinePrice(actor: TillActor, settings: Pick<TillSettings, "priceEdit">): boolean {
  const role = roleOf(actor);
  if (role === "owner") return true;
  const override = actor && typeof actor === "object" ? actor.staff?.permissions?.till_discount : undefined;
  if (typeof override === "boolean") return override;
  if (role === "manager") return true;
  return role === "cashier" && settings.priceEdit === "everyone";
}

/** The prices a person in this role may set on a line whose list price is `list`. `max` is null = no upper limit. */
export function priceBounds(actor: TillActor, settings: Pick<TillSettings, "maxDiscountPercent">, list: number): { min: number; max: number | null } {
  const role = roleOf(actor);
  if (role === "owner" || role === "manager") return { min: 0, max: null };
  return { min: roundMoney(list * (1 - settings.maxDiscountPercent / 100)), max: roundMoney(list) };
}

export type LinePriceMode = "percent" | "amount" | "price";

export type LinePriceResult =
  | { ok: true; price: number; manual: "discount" | "override" | null }
  | { ok: false; reason: "invalid" | "too_low" | "too_high"; limit?: number };

/** The unit price a "discount" gives: `value` percent or `value` currency units off the list price. */
export function discountedPrice(list: number, mode: "percent" | "amount", value: number): number {
  return roundMoney(mode === "percent" ? list * (1 - value / 100) : list - value);
}

/** The discount a price stands for, in percent of the list price (0 when it is not lower). */
export function discountPercentOf(list: number, price: number): number {
  if (!(list > 0) || !(price < list)) return 0;
  return Math.round(((list - price) / list) * 1000) / 10;
}

/**
 * Validates one change. "percent"/"amount" are discounts (marked `discount`), "price" is a typed new unit price (marked `override`).
 * A price equal to the list price is "no change" (`manual: null`).
 */
export function resolveLinePrice(input: { role: TillActor; settings: Pick<TillSettings, "priceEdit" | "maxDiscountPercent">; list: number; mode: LinePriceMode; value: number }): LinePriceResult {
  const { role, settings, list, mode, value } = input;
  if (!canChangeLinePrice(role, settings) || !Number.isFinite(value) || value < 0 || !Number.isFinite(list) || list < 0) return { ok: false, reason: "invalid" };
  if (mode === "percent" && value > 100) return { ok: false, reason: "invalid" };
  const price = mode === "price" ? roundMoney(value) : discountedPrice(list, mode, value);
  if (price < 0) return { ok: false, reason: "invalid" };
  const { min, max } = priceBounds(role, settings, list);
  if (price < min) return { ok: false, reason: "too_low", limit: min };
  if (max !== null && price > max) return { ok: false, reason: "too_high", limit: max };
  if (price === roundMoney(list)) return { ok: true, price, manual: null };
  return { ok: true, price, manual: mode === "price" ? "override" : "discount" };
}

/** The cart line with this price. `manual: null` goes back to the list price (the fields are removed). */
export function withLinePrice(item: CartItem, result: Extract<LinePriceResult, { ok: true }>): CartItem {
  // A hand price replaces a price-level price: the line is the cashier's now (it keeps it when the level changes).
  const { level, ...rest } = item;
  void level;
  if (result.manual === null) {
    const { listPrice, manual, ...plain } = rest;
    void listPrice;
    void manual;
    return { ...plain, price: roundMoney(item.listPrice ?? item.price) };
  }
  return { ...rest, listPrice: item.listPrice ?? item.price, price: result.price, manual: result.manual };
}

/** True for a line whose price was changed on purpose (and that can show the list price next to the charged one). */
export const hasManualPrice = (item: Pick<CartItem, "manual" | "listPrice" | "price" | "packId">): boolean =>
  !item.packId && !!item.manual && item.listPrice !== undefined && roundMoney(item.listPrice) !== roundMoney(item.price);

/** What the line total comes to at the charged price (same maths as the server). */
export const chargedLineTotal = (item: Pick<CartItem, "price" | "quantity">): number => lineTotal(item.price, item.quantity);

/** "-20%" style note for a receipt line: only when a list price was recorded and the charged price is lower. */
export function receiptDiscountPercent(listPrice: number | null | undefined, price: number): number | null {
  if (listPrice === null || listPrice === undefined) return null;
  const pct = discountPercentOf(listPrice, price);
  return pct > 0 ? pct : null;
}
