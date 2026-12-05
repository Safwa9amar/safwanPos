const nothing = (v: unknown) => v === null || v === undefined || v === "";

/** How a field's values are compared (the server declares one per field). */
export type ValueKind = "text" | "number" | "date" | "boolean" | "list";

/** Product fields that are not plain text. Everything else (title, brand, description, category, sale_unit, image) is text. */
const PRODUCT_KINDS: Record<string, ValueKind> = {
  barcodes: "list",
  pos_price: "number", online_price: "number", cost_price: "number", min_stock: "number",
  production_date: "date", expiry_date: "date",
  is_available: "boolean",
};
export const productFieldKind = (field: string): ValueKind => PRODUCT_KINDS[field] ?? "text";

const day = /^\d{4}-\d{2}-\d{2}/;

/**
 * Equal as the screens see it: null = "" = missing; then by the field's kind. Text compares as text
 * (`"007"` ≠ `"7"`, `"012345678905"` ≠ `"0012345678905"`), numbers (money / quantity) to 3 decimals
 * (`10` = `"10.00"`), dates by day, lists of text element by element.
 * A copy of the server's `sameValue` (blink-server `pos-sync-merge.ts`): keep the two in step.
 */
export function sameValue(a: unknown, b: unknown, kind: ValueKind = "text"): boolean {
  if (nothing(a) || nothing(b)) return nothing(a) && nothing(b);
  if (kind === "list") {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => String(x) === String(b[i]));
  }
  if (kind === "boolean") return a === b;
  if (kind === "number") {
    const na = Number(a);
    const nb = Number(b);
    return Number.isFinite(na) && Number.isFinite(nb) ? Math.abs(na - nb) < 0.0005 : String(a) === String(b);
  }
  if (kind === "date") return day.test(String(a)) && day.test(String(b)) ? String(a).slice(0, 10) === String(b).slice(0, 10) : String(a) === String(b);
  return String(a) === String(b);
}
