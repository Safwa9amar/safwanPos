export function marginPct(price: number, cost: number | null | undefined): number | null {
  if (cost == null || !(price > 0)) return null;
  return Math.round(((price - cost) / price) * 1000) / 10;
}

/** i18n key for a movement row: the sub-reason when there is one (adjustments), else the reason. */
export function movementLabelKey(reason: string, sub: string | null): string {
  return sub ? `inventory.stock.sub.${sub}` : `inventory.stock.reason.${reason}`;
}

export const ADJUST_IN_REASONS = ["found", "customer_return", "opening", "correction"] as const;
export const ADJUST_OUT_REASONS = ["damaged", "lost", "expired", "theft", "own_use", "correction"] as const;
