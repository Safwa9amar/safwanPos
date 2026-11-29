/** Delivery terms helpers, ported from the Blink app (hooks/merchant-store-display.ts). */

export const MAX_DELIVERY_MINUTES = 240;

export interface DeliveryWindow {
  min: number;
  max: number;
}

/** "15-25 min", "15 – 25", "20 min", "20" -> a minute range. Null when not in that shape. */
export function parseDeliveryTime(value: string | null | undefined): DeliveryWindow | null {
  const m = /^\s*(\d{1,3})\s*(?:[-–—]\s*(\d{1,3})\s*)?(?:min(?:ute)?s?\.?)?\s*$/i.exec(value ?? "");
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] != null ? Number(m[2]) : a;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

/** Minutes -> the stored shape customers see ("15-25 min"; "20 min" when both ends match). */
export function formatDeliveryTime({ min, max }: DeliveryWindow): string {
  return min === max ? `${min} min` : `${min}-${max} min`;
}

/** Why a typed estimate is rejected, or null when fine (empty = no estimate). */
export function deliveryTimeError(value: string): "format" | "range" | null {
  if (!value.trim()) return null;
  const w = parseDeliveryTime(value);
  if (!w) return "format";
  if (w.min < 1 || w.max > MAX_DELIVERY_MINUTES) return "range";
  return null;
}

/** Typed estimate -> stored value: canonical "15-25 min", or null to clear. */
export function normalizeDeliveryTime(value: string): string | null {
  const w = parseDeliveryTime(value);
  return w ? formatDeliveryTime(w) : null;
}

/** "150", "99.5", "99,5" -> number; NaN when invalid. */
export function parseAmount(value: string): number {
  const v = value.trim().replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(v) ? Number(v) : NaN;
}

/** Emptied amount means 0 (no fee / no minimum). */
export function formAmount(value: string): number {
  return value.trim() ? parseAmount(value) : 0;
}
