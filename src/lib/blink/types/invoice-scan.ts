/**
 * Supplier-invoice scan contract (blink-server `/pos/invoice-scans/*`).
 * Mirrors docs/superpowers/specs/2026-12-05-pos-invoice-scan-design.md; the
 * wire format is snake_case and is used as-is by the review screen.
 */

/** A region of a page, normalised 0..1; `page` is 0-based. */
export type Box = { page: number; x: number; y: number; w: number; h: number };

export type ScanSource = "upload" | "camera" | "phone";
export type ScanStatus = "ready" | "failed" | "saved" | "discarded";
export type PurchaseKind = "supplier" | "direct";
export type LineFlag = "qty_unsure" | "price_unsure" | "total_mismatch" | "unreadable";
export type MatchStatus = "matched" | "check" | "new";

export interface DuplicateRef {
  kind: PurchaseKind;
  id: string;
  invoice_number: string;
  date: string;
}

export interface ScanLineProduct {
  id: string;
  title: string;
  image_url: string | null;
  stock: number;
  cost_price: number | null;
  pos_price: number | null;
  sale_unit: string | null;
}

export interface ScanCandidate {
  id: string;
  title: string;
  image_url: string | null;
  score: number;
}

export interface ScanLine {
  /** "l1", "l2"… */
  id: string;
  raw_name: string;
  quantity: number | null;
  unit_price: number | null;
  line_total: number | null;
  /** 1 when none. */
  pack_size: number;
  unit_quantity: number | null;
  unit_cost: number | null;
  box: Box | null;
  flags: LineFlag[];
  match: {
    status: MatchStatus;
    by: "alias" | "barcode" | "search" | null;
    product: ScanLineProduct | null;
    candidates: ScanCandidate[];
    library: { id: string; title: string; image_url: string | null } | null;
  };
}

export interface ScanHeader {
  supplier_name: string | null;
  supplier_tax_id: string | null;
  supplier_rc: string | null;
  supplier_phone: string | null;
  invoice_number: string | null;
  /** YYYY-MM-DD */
  invoice_date: string | null;
  total_ht: number | null;
  total_tva: number | null;
  total_ttc: number | null;
  tva_rate: number | null;
  amount_paid: number | null;
  boxes: Partial<Record<"supplier" | "invoice_number" | "invoice_date" | "totals", Box>>;
}

export interface SupplierMatch {
  supplier_id: string;
  name: string;
  phone: string | null;
  balance: number;
  by: "tax_id" | "phone" | "name";
}

export interface InvoiceScan {
  id: string;
  status: ScanStatus;
  error: string | null;
  source: ScanSource;
  created_at: string;
  pages: { url: string; width: number; height: number }[];
  /** false = AI-only (no Vision key): no boxes, no OCR cross-check. */
  ocr_used: boolean;
  kind_suggestion: PurchaseKind;
  header: ScanHeader;
  supplier_match: SupplierMatch | null;
  checks: {
    lines_total: number;
    lines_match_total: boolean | null;
    duplicate: DuplicateRef | null;
  };
  lines: ScanLine[];
}

export type SaveProduct =
  | { type: "existing"; product_id: string }
  | { type: "library"; library_id: string; pos_price?: number | null }
  | { type: "new"; title: string; pos_price?: number | null };

export interface SaveLine {
  /** Scan line id; null for lines the merchant added. */
  line_id?: string | null;
  raw_name?: string | null;
  pack_size?: number;
  product: SaveProduct;
  /** In sale units (after pack conversion), > 0. */
  quantity: number;
  /** Per sale unit, >= 0, already HT or TTC as chosen. */
  cost_price: number;
  update_cost: boolean;
}

export interface SaveBody {
  kind: PurchaseKind;
  supplier_id?: string;
  new_supplier?: { name: string; phone: string; tax_id?: string | null };
  vendor_name?: string | null;
  invoice_number?: string | null;
  invoice_date?: string | null;
  payment?: { mode: "full" | "partial" | "credit"; amount?: number };
  force_duplicate?: boolean;
  lines: SaveLine[];
}

export interface SaveResult {
  kind: PurchaseKind;
  purchase_id: string;
  invoice_number: string | null;
  products_restocked: number;
  units_received: number;
  products_created: number;
  cost_updates: number;
  supplier: { id: string; name: string; balance: number } | null;
}

export interface ScanLink {
  token: string;
  url: string;
  expires_at: string;
}

export type LinkState = "waiting" | "ready" | "failed" | "expired";
export interface LinkStatus {
  status: LinkState;
  scan_id: string | null;
}

export interface PhoneLinkInfo {
  valid: boolean;
  store_name: string | null;
  expires_at: string | null;
}

export type ScanErrorCode =
  | "duplicate_invoice"
  | "scan_not_ready"
  | "ai_unavailable"
  | "ocr_failed"
  | "ai_failed"
  | "link_expired"
  | "throttled"
  | "not_found"
  | "invalid"
  | "network"
  | "unknown";

/** What every scan action returns on failure. */
export interface ScanActionError {
  error: string;
  code: ScanErrorCode;
  duplicate?: DuplicateRef;
}

export function isScanError<T extends object>(r: T | ScanActionError): r is ScanActionError {
  return "error" in r && typeof (r as ScanActionError).error === "string";
}
