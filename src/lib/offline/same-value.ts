const nothing = (v: unknown) => v === null || v === undefined || v === "";

/**
 * How a field is compared (the server declares one per field: `PRODUCT_FIELD_KINDS`, `SUPPLIER_FIELD_KINDS`,
 * `PAYMENT_FIELD_KINDS` in blink-server). Only the numeric kinds ever turn text into a number.
 */
export type MergeKind = "text" | "money" | "quantity" | "number" | "date" | "boolean" | "list";
export type ValueKind = MergeKind;

/** Copies of the server's maps; `same-value.test.ts` pins them. Keep in step. */
export const PRODUCT_FIELD_KINDS: Record<string, MergeKind> = {
  title: "text", description: "text", brand: "text", category: "text", barcodes: "list", pos_price: "money", online_price: "money", cost_price: "money",
  pack_qty: "quantity", pack_price: "money", price_2: "money", price_3: "money", pack_barcodes: "list",
  min_stock: "quantity", sale_unit: "text", production_date: "date", expiry_date: "date", is_available: "boolean", image: "text",
};
export const SUPPLIER_FIELD_KINDS: Record<string, MergeKind> = {
  name: "text", contact_name: "text", email: "text", phone: "text", address: "text", tax_id: "text", category: "text", payment_terms: "text",
  delivery_schedule: "text", communication_channel: "text", status: "text", logo_url: "text", contract_start_date: "date", contract_end_date: "date",
  monthly_supply_quota: "number", quality_rating: "number", notes: "text",
};
export const PAYMENT_FIELD_KINDS: Record<string, MergeKind> = { amount: "money", notes: "text" };

export const productFieldKind = (field: string): MergeKind => PRODUCT_FIELD_KINDS[field] ?? "text";
/** A field of any synced row: product, then supplier, then payment; anything else is text. */
export const fieldKind = (field: string): MergeKind => PRODUCT_FIELD_KINDS[field] ?? SUPPLIER_FIELD_KINDS[field] ?? PAYMENT_FIELD_KINDS[field] ?? "text";
export const supplierFieldKind = (field: string): MergeKind => SUPPLIER_FIELD_KINDS[field] ?? "text";

const DAY = /^\d{4}-\d{2}-\d{2}/;

function sameNumber(a: unknown, b: unknown, scale: number): boolean {
  const na = typeof a === "number" ? a : /^\s*-?\d+(\.\d+)?\s*$/.test(String(a)) ? Number(a) : NaN;
  const nb = typeof b === "number" ? b : /^\s*-?\d+(\.\d+)?\s*$/.test(String(b)) ? Number(b) : NaN;
  if (Number.isNaN(na) || Number.isNaN(nb)) return String(a) === String(b);
  return Math.round(na * scale) === Math.round(nb * scale);
}

/**
 * Equal as the screens see it: blank (null / undefined / "") equals blank in every kind; text exactly (no trim,
 * no numbers); money to the cent (numeric strings accepted: 10 = "10.00"); quantity and number to 3 decimals;
 * dates by their first 10 characters when both look like dates, else as text; booleans strictly; lists element by element as text, in order.
 * A copy of the server's `sameValue` (blink-server `pos-sync-merge.ts`): keep the two in step.
 */
export function sameValue(a: unknown, b: unknown, kind: MergeKind = "text"): boolean {
  if (nothing(a) || nothing(b)) return nothing(a) && nothing(b);
  switch (kind) {
    case "list":
      return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameValue(x, b[i], "text"));
    case "boolean":
      return a === b;
    case "money":
      return sameNumber(a, b, 100);
    case "quantity":
    case "number":
      return sameNumber(a, b, 1000);
    case "date":
      return DAY.test(String(a)) && DAY.test(String(b)) ? String(a).slice(0, 10) === String(b).slice(0, 10) : String(a) === String(b);
    default:
      return String(a) === String(b);
  }
}
