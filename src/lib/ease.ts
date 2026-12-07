/** Pure easing helpers for the animated numbers. */

export const easeOutCubic = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 3);
};

/** The value `progress` (0..1, linear time) of the way from `from` to `to`. Exactly `to` at progress >= 1. */
export function rollValue(from: number, to: number, progress: number): number {
  if (progress >= 1 || from === to) return to;
  if (progress <= 0) return from;
  return from + (to - from) * easeOutCubic(progress);
}
