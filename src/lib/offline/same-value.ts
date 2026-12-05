const nothing = (v: unknown) => v === null || v === undefined || v === "";

/**
 * Equal as the screens see it: null = "" = missing, numbers to 3 decimals, arrays in order, dates by day.
 * A copy of the server's `sameValue` (blink-server `pos-sync-merge.ts`): keep the two in step.
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (nothing(a) || nothing(b)) return nothing(a) && nothing(b);
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameValue(x, b[i]));
  }
  if (typeof a === "boolean" || typeof b === "boolean") return a === b;
  const na = typeof a === "number" || /^-?\d+(\.\d+)?$/.test(String(a)) ? Number(a) : NaN;
  const nb = typeof b === "number" || /^-?\d+(\.\d+)?$/.test(String(b)) ? Number(b) : NaN;
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return Math.abs(na - nb) < 0.0005;
  const day = /^\d{4}-\d{2}-\d{2}/;
  if (day.test(String(a)) && day.test(String(b))) return String(a).slice(0, 10) === String(b).slice(0, 10);
  return String(a) === String(b);
}
