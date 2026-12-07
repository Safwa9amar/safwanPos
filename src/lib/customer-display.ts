import { calculateCartTotals, clampDiscount, lineTotal, resolveAmountPaid, type PaymentType } from "@/lib/cart-math";
import { roundMoney } from "@/lib/money";

/**
 * Customer display: the second screen that faces the customer. The till and the display are two windows of the
 * same browser on the same PC, so they talk through a BroadcastChannel (see `customer-display-channel.ts`);
 * nothing goes through the server and it works offline. This file is the pure part: the messages and what the
 * display shows for them.
 */

/** After a sale the display shows the amounts and a thank-you for this long, then goes back to the welcome. */
export const PAID_SCREEN_MS = 8000;

/** One channel per store, so two stores open in two tabs never show each other's baskets. */
export const displayChannelName = (storeId: string): string => `blink-customer-display:${storeId || "store"}`;

export interface DisplayLine {
  name: string;
  quantity: number;
  unit: string;
  /** What the customer pays per unit. */
  unitPrice: number;
  /** The shelf price when the till charges less (struck through on the display). */
  listPrice?: number;
  lineTotal: number;
}

export interface CartMessage {
  type: "cart";
  storeName: string;
  logo: string | null;
  currency?: string;
  lines: DisplayLine[];
  subtotal: number;
  discount: number;
  total: number;
}

export interface PaidMessage {
  type: "paid";
  total: number;
  paid: number;
  change: number;
  paymentType: PaymentType;
  /** Optional, so the welcome screen after the thank-you keeps the shop's name. */
  storeName?: string;
  logo?: string | null;
}

export interface IdleMessage {
  type: "idle";
  storeName?: string;
  logo?: string | null;
}

/** Till -> display: "I am here" (sent when the till starts and before it answers a hello). */
export interface PingMessage {
  type: "ping";
}

/** Display -> till: "I just opened, send me what you show now". */
export interface HelloMessage {
  type: "hello";
}

/** What the till sends (and answers a hello with). */
export type StateMessage = CartMessage | PaidMessage | IdleMessage;
export type DisplayMessage = StateMessage | PingMessage | HelloMessage;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const num = (v: unknown, fallback = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v : fallback);

/** A message from the channel, checked and cleaned; null when it is not one of ours (never trust the wire). */
export function parseDisplayMessage(raw: unknown): DisplayMessage | null {
  if (!isObj(raw)) return null;
  switch (raw.type) {
    case "hello":
      return { type: "hello" };
    case "ping":
      return { type: "ping" };
    case "idle":
      return { type: "idle", storeName: typeof raw.storeName === "string" ? raw.storeName : undefined, logo: typeof raw.logo === "string" ? raw.logo : null };
    case "paid": {
      const paymentType = raw.paymentType === "CARD" || raw.paymentType === "CREDIT" ? raw.paymentType : "CASH";
      return {
        type: "paid",
        total: num(raw.total),
        paid: num(raw.paid),
        change: num(raw.change),
        paymentType,
        storeName: typeof raw.storeName === "string" ? raw.storeName : undefined,
        logo: typeof raw.logo === "string" ? raw.logo : null,
      };
    }
    case "cart": {
      const lines: DisplayLine[] = Array.isArray(raw.lines)
        ? raw.lines.filter(isObj).map((l) => {
            const unitPrice = num(l.unitPrice);
            const listPrice = num(l.listPrice, 0);
            return {
              name: str(l.name),
              quantity: num(l.quantity),
              unit: str(l.unit, "EACH"),
              unitPrice,
              ...(listPrice > unitPrice ? { listPrice } : {}),
              lineTotal: num(l.lineTotal),
            };
          })
        : [];
      return {
        type: "cart",
        storeName: str(raw.storeName),
        logo: typeof raw.logo === "string" ? raw.logo : null,
        currency: typeof raw.currency === "string" ? raw.currency : undefined,
        lines,
        subtotal: num(raw.subtotal),
        discount: num(raw.discount),
        total: num(raw.total),
      };
    }
    default:
      return null;
  }
}

/** A till cart line as far as the display cares. `listPrice` is optional: the till may not carry it yet. */
export interface TillCartLine {
  name: string;
  price: number;
  quantity: number;
  unit: string;
  listPrice?: number;
}

/**
 * The till's cart -> the `cart` message. Line totals and the subtotal use the same cent-exact maths as the sale, so
 * the customer sees the number the cashier will charge. Shows no cost, no stock and no customer.
 * `discount` is the whole-sale discount amount (clamped to the subtotal).
 */
export function cartMessageOf(input: {
  storeName: string;
  logo: string | null;
  currency?: string;
  items: readonly TillCartLine[];
  discount?: number;
}): CartMessage {
  const lines: DisplayLine[] = input.items.map((i) => ({
    name: i.name,
    quantity: i.quantity,
    unit: i.unit,
    unitPrice: i.price,
    ...(typeof i.listPrice === "number" && i.listPrice > i.price ? { listPrice: i.listPrice } : {}),
    lineTotal: lineTotal(i.price, i.quantity),
  }));
  const { subtotal } = calculateCartTotals([...input.items]);
  const discount = clampDiscount(input.discount ?? 0, subtotal);
  return {
    type: "cart",
    storeName: input.storeName,
    logo: input.logo,
    ...(input.currency ? { currency: input.currency } : {}),
    lines,
    subtotal,
    discount,
    total: roundMoney(subtotal - discount),
  };
}

/**
 * The `paid` message for a finished sale, with the same arithmetic as the till (`resolveAmountPaid`).
 * `finalAmount` = what the customer owes after the discount; `entered` = the figure typed in the dialog
 * (the banknote handed over for cash). Cash shows the tendered amount and the change; card shows the exact total.
 */
export function paidMessageOf(paymentType: PaymentType, entered: unknown, finalAmount: number): Omit<PaidMessage, "type"> {
  const total = roundMoney(finalAmount);
  const r = resolveAmountPaid(paymentType, entered, total);
  const paid = paymentType === "CASH" ? roundMoney(total + r.change) : r.amountPaid;
  return { total, paid, change: r.change, paymentType };
}

/** The index of the line that changed (new, or its quantity/price moved) between two baskets; the last line when unsure. */
export function changedLineIndex(prev: readonly DisplayLine[] | undefined, next: readonly DisplayLine[]): number {
  if (next.length === 0) return -1;
  if (prev && prev.length > 0) {
    let found = -1;
    next.forEach((l, i) => {
      const before = prev.find((p) => p.name === l.name && p.unitPrice === l.unitPrice);
      if (!before || before.quantity !== l.quantity) found = i;
    });
    if (found >= 0) return found;
  }
  return next.length - 1;
}

/** What the reducer remembers between messages. `at` is when the state began (ms, the caller's clock). */
export type DisplayStore =
  | { kind: "idle"; storeName: string; logo: string | null }
  | { kind: "cart"; cart: CartMessage; focus: number; storeName: string; logo: string | null }
  | { kind: "paid"; paid: PaidMessage; at: number; storeName: string; logo: string | null };

export const initialDisplayStore: DisplayStore = { kind: "idle", storeName: "", logo: null };

/**
 * Folds one message into the display state. Rules:
 * - `cart` with lines shows the basket (and replaces a thank-you: the next customer started);
 * - `cart` with NO lines or `idle` shows the welcome, except during the thank-you, which the till would
 *   otherwise cut short by emptying the basket right after the sale: it ends by itself after PAID_SCREEN_MS;
 * - `paid` shows the amounts and starts the clock.
 * `ping` / `hello` do not change what is shown.
 */
export function reduceDisplay(prev: DisplayStore, msg: DisplayMessage, now: number): DisplayStore {
  switch (msg.type) {
    case "ping":
    case "hello":
      return prev;
    case "paid": {
      const storeName = msg.storeName ?? prev.storeName;
      const logo = msg.logo ?? prev.logo;
      return { kind: "paid", paid: msg, at: now, storeName, logo };
    }
    case "idle": {
      const storeName = msg.storeName ?? prev.storeName;
      const logo = msg.logo ?? prev.logo;
      if (prev.kind === "paid" && now - prev.at < PAID_SCREEN_MS) return { ...prev, storeName, logo };
      return { kind: "idle", storeName, logo };
    }
    case "cart": {
      const storeName = msg.storeName || prev.storeName;
      const logo = msg.logo ?? prev.logo;
      if (msg.lines.length === 0) {
        if (prev.kind === "paid" && now - prev.at < PAID_SCREEN_MS) return { ...prev, storeName, logo };
        return { kind: "idle", storeName, logo };
      }
      const before = prev.kind === "cart" ? prev.cart.lines : undefined;
      return { kind: "cart", cart: msg, focus: changedLineIndex(before, msg.lines), storeName, logo };
    }
  }
}

export interface DisplayView {
  kind: "idle" | "cart" | "paid";
  storeName: string;
  logo: string | null;
  cart?: CartMessage;
  focus?: number;
  paid?: PaidMessage;
  /** While `paid`: ms until the display returns to the welcome (a timer target, so tests need no timers). */
  idleInMs: number | null;
}

/** What to draw at time `now`: the reduced state, with an expired thank-you already turned into the welcome. */
export function displayStateOf(store: DisplayStore, now: number): DisplayView {
  if (store.kind === "paid") {
    const left = store.at + PAID_SCREEN_MS - now;
    if (left <= 0) return { kind: "idle", storeName: store.storeName, logo: store.logo, idleInMs: null };
    return { kind: "paid", storeName: store.storeName, logo: store.logo, paid: store.paid, idleInMs: left };
  }
  if (store.kind === "cart") return { kind: "cart", storeName: store.storeName, logo: store.logo, cart: store.cart, focus: store.focus, idleInMs: null };
  return { kind: "idle", storeName: store.storeName, logo: store.logo, idleInMs: null };
}
