/** Pure helpers for the add-product sheet (steps, quick profit, stock stepper). */

/** Quick profit chips: the markups offered on the buy price. */
export const QUICK_MARKUPS = [10, 20, 30, 50] as const;

/** Till price for a buy price plus `pct` percent, rounded to the nearest 5 (cents when that would round to 0). Null without a usable cost. */
export function quickPrice(cost: number | null | undefined, pct: number): number | null {
  if (cost == null || !Number.isFinite(cost) || cost <= 0) return null;
  const raw = cost * (1 + pct / 100);
  const five = Math.round(raw / 5) * 5;
  return five > 0 ? five : Math.round(raw * 100) / 100;
}

export type Profit =
  | { state: "unknown" }
  | { state: "profit"; amount: number; pct: number }
  | { state: "loss"; amount: number; pct: number };

/** Profit per unit of a till price over a buy price (percent = markup on the buy price, as the quick chips). */
export function profitOf(cost: number | null | undefined, price: number | null | undefined): Profit {
  if (cost == null || price == null || !Number.isFinite(cost) || !Number.isFinite(price) || !(cost > 0) || !(price > 0)) {
    return { state: "unknown" };
  }
  const amount = Math.round((price - cost) * 100) / 100;
  const pct = Math.round(((price - cost) / cost) * 100);
  return price >= cost ? { state: "profit", amount, pct } : { state: "loss", amount, pct };
}

/** Which of the three steps (product, price, stock) are filled. */
export function stepsDone(v: { name?: string | null; price?: number | null; stock?: number | null }): [boolean, boolean, boolean] {
  return [(v.name ?? "").trim() !== "", Number(v.price) > 0, Number(v.stock) > 0];
}

/** Stock after pressing - / +: never below 0, no float noise (weighted units step by 0.001). */
export function stepStock(current: number | null | undefined, direction: 1 | -1, step: number): number {
  const base = Number.isFinite(Number(current)) ? Number(current) : 0;
  return Math.max(0, Math.round((base + direction * step) * 1000) / 1000);
}
