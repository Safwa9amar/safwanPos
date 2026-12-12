// The + / − keys of the till: one step up or down on a cart line, the same step as the line's own + / − buttons.
import { isWeightedUnit } from "@/lib/blink/types/catalog";
import { SALE_LIMITS } from "@/lib/offline/sale";

export interface SteppableLine {
  quantity: number;
  unit: string;
  stock: number;
  packId?: string;
  carton?: { qty: number } | null;
}

/** One step of a line: a whole carton, 0.1 of a weighed product, else 1. */
export const lineStep = (line: SteppableLine): number => (line.carton ? line.carton.qty : isWeightedUnit(line.unit) ? 0.1 : 1);

/**
 * The quantity after one step (`dir` +1 / -1). Null = nothing to do (a pack already at its stock). Zero or less = the line goes away,
 * as with the − button.
 */
export function steppedQuantity(line: SteppableLine, dir: 1 | -1): number | null {
  const step = lineStep(line);
  if (dir === 1) {
    if (line.packId && line.quantity >= line.stock) return null;
    return parseFloat(Math.min(SALE_LIMITS.maxQuantity, line.quantity + step).toFixed(3));
  }
  return parseFloat((line.quantity - step).toFixed(3));
}

/**
 * The line the keys act on: the last one added or increased (`lastKey`), else the last line of the cart. `keyOf` gives a line's key.
 */
export function targetLine<T>(items: readonly T[], lastKey: string | null, keyOf: (item: T) => string): T | null {
  if (items.length === 0) return null;
  return items.find((i) => keyOf(i) === lastKey) ?? items[items.length - 1];
}

/** The key of the line that was just added or increased between two states of a cart (the last such line), or null. */
export function touchedKey(before: ReadonlyMap<string, number>, after: readonly { key: string; quantity: number }[]): string | null {
  let out: string | null = null;
  for (const l of after) if ((before.get(l.key) ?? 0) < l.quantity) out = l.key;
  return out;
}
