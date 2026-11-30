// Backup & restore (owner only): pure helpers shared by the route handlers and the page.
// The file format and every rule live in blink-server (src/lib/pos-backup.ts).

/** Vercel rejects request bodies above 4.5 MB, so the upload limit stays below that. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/** Backup sections in display order (pos_* tables in FK order, then catalog + settings). */
export const BACKUP_SECTIONS = [
  "pos_customers",
  "pos_payments",
  "pos_sales",
  "pos_sale_items",
  "pos_suppliers",
  "pos_supplier_payments",
  "pos_supplier_credits",
  "pos_purchase_orders",
  "pos_purchase_order_items",
  "pos_direct_purchases",
  "pos_direct_purchase_items",
  "pos_purchase_price_history",
  "pos_repair_jobs",
  "pos_repair_status_events",
  "pos_repair_parts",
  "pos_repair_payments",
  "pos_part_purchases",
  "pos_part_purchase_items",
  "pos_receipt_images",
  "pos_expense_categories",
  "pos_expenses",
  "pos_income_categories",
  "pos_capital_entries",
  "pos_reports",
  "pos_barcodes",
  "pos_staff",
  "store_products",
  "store_settings",
] as const;
export type BackupSection = (typeof BACKUP_SECTIONS)[number];

export interface TableDiff {
  new: number;
  changed: number;
  unchanged: number;
  skipped?: number;
}
export interface RestoreWarning {
  code: string;
  table: string;
  count: number;
  column?: string;
}
export interface RestoreReport {
  applied: boolean;
  tables: Record<string, TableDiff>;
  warnings: RestoreWarning[];
}

export function slugify(name: string): string {
  const s = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s || "store";
}

/** `blink-pos-backup-<store-slug>-<YYYY-MM-DD-HHmm>.json` (the given date's own clock). */
export function backupFileName(storeName: string, d: Date, utc = false): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const y = utc ? d.getUTCFullYear() : d.getFullYear();
  const mo = utc ? d.getUTCMonth() : d.getMonth();
  const da = utc ? d.getUTCDate() : d.getDate();
  const h = utc ? d.getUTCHours() : d.getHours();
  const mi = utc ? d.getUTCMinutes() : d.getMinutes();
  return `blink-pos-backup-${slugify(storeName)}-${y}-${p(mo + 1)}-${p(da)}-${p(h)}${p(mi)}.json`;
}

/** Translation key (without the `backup.` prefix) for a failed restore/preview response. */
export function errorKey(status: number, body: { code?: string; error?: string } | null): string {
  const code = body?.code;
  if (status === 413) return "error.too_large";
  if (status === 403 && code === "pin_locked") return "error.pin_locked";
  if (status === 403 && code === "pos_role_denied") return "error.owner_only";
  if (status === 403) return "error.wrong_pin";
  if (status === 400 && body?.error === "PIN not set up") return "error.pin_not_set";
  switch (code) {
    case "invalid_file":
    case "unsupported_version":
    case "checksum_mismatch":
    case "wrong_store":
    case "foreign_rows":
    case "invalid_rows":
    case "conflict":
      return `error.${code}`;
    default:
      return "error.generic";
  }
}

export const totalChanges = (tables: Record<string, TableDiff>) =>
  Object.values(tables).reduce((n, t) => n + t.new + t.changed, 0);

/** Cheap client-side sniff before uploading: is this even a Blink POS backup? */
export function looksLikeBackup(text: string): boolean {
  return /"format"\s*:\s*"blink-pos-backup"/.test(text.slice(0, 4096));
}
