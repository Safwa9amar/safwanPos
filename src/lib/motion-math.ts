/** Pure helpers behind the motion layer (kept free of React / DOM so they are unit-tested). */

/** Delay in ms for the item at `index` (0-based) of a staggered group: `step` per item, capped at `cap` steps. */
export function staggerDelay(index: number, step = 35, cap = 8): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  return Math.min(Math.floor(index), cap) * step;
}

/** Worst-case total time of a stagger: the last delayed item's delay plus its own duration. */
export function staggerTotal(count: number, step = 35, cap = 8, duration = 220): number {
  if (count <= 0) return 0;
  return staggerDelay(count - 1, step, cap) + duration;
}

/** True when a counter went up (the bell wiggles, the badge pops). Never on first value, never on a decrease. */
export function increased(prev: number | null | undefined, next: number): boolean {
  return typeof prev === "number" && Number.isFinite(next) && next > prev;
}

export type Box = { left: number; top: number; width: number; height: number };

/**
 * Where the sliding tab pill goes: the active trigger's box relative to the tab list's own box. Uses physical offsets
 * on purpose (it is applied as an inline translate), so it is correct in RTL too because both boxes come from the browser.
 */
export function pillBox(trigger: Box, list: Box): Box {
  return {
    left: Math.round((trigger.left - list.left) * 100) / 100,
    top: Math.round((trigger.top - list.top) * 100) / 100,
    width: Math.round(trigger.width * 100) / 100,
    height: Math.round(trigger.height * 100) / 100,
  };
}

/**
 * Whether a list should still play its entrance. Stays on until the first rows have been on screen for `settleMs`,
 * then off for good (the caller keeps the result sticky), so filters / sorting / refreshes never replay it.
 */
export function enterWindowOpen(firstRowsAt: number | null, now: number, settleMs = 700): boolean {
  if (firstRowsAt === null) return true;
  return now - firstRowsAt < settleMs;
}
