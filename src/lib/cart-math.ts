
import { roundMoney, toMoney } from "@/lib/money";

/** Payment methods the till offers (blink-server stores them lower-case). */
export type PaymentType = "CASH" | "CARD" | "CREDIT";

export interface CartTotals {
  subtotal: number;
  totalItems: number;
  totalAmount: number;
}

interface PricedLine {
  price: number;
  quantity: number;
}

/**
 * One line's total, exactly as the server computes it: `round(round(price, 2) x round(qty, 3), 2)` in exact
 * decimals, half up. Integer maths (BigInt, so a huge line cannot lose precision) instead of `price * qty`,
 * which is off by a centime on about 0.2% of weighted lines.
 */
export function lineTotal(price: number, quantity: number): number {
  if (!Number.isFinite(price) || !Number.isFinite(quantity)) return 0;
  const p = BigInt(Math.round(price * 100));
  const q = BigInt(Math.round(quantity * 1000));
  const product = p * q;
  const zero = BigInt(0);
  const half = BigInt(500);
  const thousand = BigInt(1000);
  const cents = product >= zero ? (product + half) / thousand : -((-product + half) / thousand);
  return Number(cents) / 100;
}

/**
 * Totals a basket, rounding each line before summing so weighted-goods lines
 * (0.35 kg at 249.99) cannot leave residue in the sale total.
 */
export function calculateCartTotals(items: PricedLine[]): CartTotals {
  const subtotal = roundMoney(
    items.reduce((sum, item) => sum + lineTotal(item.price, item.quantity), 0)
  );
  const totalItems = items.reduce((sum, item) => sum + item.quantity, 0);
  return { subtotal, totalItems, totalAmount: subtotal };
}

/** Clamps a discount into `[0, total]` so it can never invert the sale. */
export function clampDiscount(discount: unknown, totalAmount: number): number {
  return Math.min(toMoney(discount, 0), roundMoney(totalAmount));
}

/**
 * Decides how much of a sale the customer has actually paid.
 *
 * This is the arithmetic that used to live inline in the checkout dialog, where
 * it was wrong in a way that silently destroyed money:
 *
 *   - For a CREDIT sale the deposit box is normally left blank, which parses to
 *     `NaN`. `NaN` and `0` are both falsy, so `amount || undefined` sent
 *     `undefined`, and the server read a missing amount as "paid in full". The
 *     customer's debt was never recorded and their balance never moved.
 *
 *   - For CASH the figure typed is the banknote TENDERED, not the amount owed.
 *     Storing it made every cash sale overstate takings by the change given.
 *
 * So: a credit sale defaults to paying nothing and is capped at the sale value;
 * cash and card settle in full, with any excess returned as change.
 */
export function resolveAmountPaid(
  paymentType: PaymentType,
  enteredAmount: unknown,
  finalAmount: number
): { amountPaid: number; change: number; debt: number } {
  const total = roundMoney(finalAmount);

  if (paymentType === "CREDIT") {
    const deposit = Math.min(toMoney(enteredAmount, 0), total);
    return {
      amountPaid: deposit,
      change: 0,
      debt: roundMoney(total - deposit),
    };
  }

  const tendered = toMoney(enteredAmount, total);
  return {
    amountPaid: total,
    change: Math.max(0, roundMoney(tendered - total)),
    debt: 0,
  };
}

/**
 * How the money handed over for a CREDIT sale is shared out. The sale is paid first (up to its total, so
 * `salePaid`/`debt` are what `resolveAmountPaid` gives); what is left pays down the customer's old balance
 * (never more than they owe, never below zero); anything beyond that is change to hand back.
 */
export function splitCreditPayment(
  entered: unknown,
  saleTotal: number,
  oldBalance: number
): { salePaid: number; debt: number; oldDebtPaid: number; change: number } {
  const total = roundMoney(saleTotal);
  const handed = toMoney(entered, 0);
  const salePaid = Math.min(handed, total);
  const surplus = roundMoney(handed - salePaid);
  const owed = Math.max(0, roundMoney(oldBalance));
  const oldDebtPaid = Math.min(surplus, owed);
  return {
    salePaid,
    debt: roundMoney(total - salePaid),
    oldDebtPaid,
    change: roundMoney(surplus - oldDebtPaid),
  };
}

/**
 * Banknote amounts a cashier is likely to be handed for `total`: the next round figures above it
 * (to the nearest 100, 200, 500, 1000 and 2000), smallest first, at most `max`. The exact amount is
 * not included (the dialog has its own "exact" button).
 */
export function cashSuggestions(total: number, max = 4): number[] {
  const t = roundMoney(total);
  if (!(t > 0)) return [];
  const out = new Set<number>();
  for (const step of [100, 200, 500, 1000, 2000]) {
    const up = Math.ceil(t / step) * step;
    if (up > t) out.add(up);
  }
  return [...out].sort((a, b) => a - b).slice(0, max);
}

/**
 * How many units of each product are sitting in the carts (every open cart, not only the one on screen:
 * a parked cart holds its goods too). A pack line counts (quantity + free units) x its quantity for each of
 * its contents that names a product; contents without a product id (carts saved before it was carried) are
 * not counted.
 */
export function unitsInCarts(
  carts: {
    items: {
      productId: string;
      quantity: number;
      packId?: string;
      packItems?: { productId?: string; quantity: number; freeQty: number }[] | null;
    }[];
  }[]
): Map<string, number> {
  const out = new Map<string, number>();
  for (const cart of carts) {
    for (const item of cart.items) {
      const qty = Number(item.quantity);
      if (!(qty > 0)) continue;
      if (item.packId) {
        for (const content of item.packItems ?? []) {
          if (!content?.productId) continue;
          const units = (Number(content.quantity) || 0) + (Number(content.freeQty) || 0);
          if (units > 0) out.set(content.productId, roundMoney((out.get(content.productId) ?? 0) + units * qty));
        }
        continue;
      }
      out.set(item.productId, roundMoney((out.get(item.productId) ?? 0) + qty));
    }
  }
  return out;
}
