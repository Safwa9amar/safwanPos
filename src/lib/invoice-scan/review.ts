import { roundMoney, sumMoney } from "@/lib/money";
import type {
  Box,
  InvoiceScan,
  LineFlag,
  MatchStatus,
  PurchaseKind,
  SaveBody,
  SaveLine,
  ScanCandidate,
  ScanLine,
} from "@/lib/blink/types/invoice-scan";
import {
  costPerUnit,
  lineTotal,
  positive,
  printedBasis,
  safePack,
  tvaRatePercent,
  unitQuantity,
  type CostBasis,
} from "./math";

export type ChosenProduct =
  | {
      type: "existing";
      id: string;
      title: string;
      image_url: string | null;
      /** null when unknown (a candidate chip carries no stock). */
      stock: number | null;
      cost_price: number | null;
      pos_price: number | null;
      sale_unit: string | null;
    }
  | { type: "library"; library_id: string; title: string; image_url: string | null; pos_price: number | null }
  | { type: "new"; title: string; pos_price: number | null };

export interface ReviewLine {
  /** Scan line id, or `x1`… for lines the merchant added. */
  key: string;
  lineId: string | null;
  rawName: string;
  /** Invoice quantity (packs when `packSize` > 1). */
  quantity: number | null;
  /** Price of one invoice unit, as printed. */
  unitPrice: number | null;
  packSize: number;
  product: ChosenProduct | null;
  flags: LineFlag[];
  /** The merchant has looked at the flagged cells. */
  confirmed: boolean;
  matchStatus: MatchStatus | "manual";
  candidates: ScanCandidate[];
  library: ScanLine["match"]["library"];
  box: Box | null;
}

export type SupplierChoice =
  | { mode: "none" }
  | { mode: "existing"; id: string }
  | { mode: "new"; name: string; phone: string; taxId: string };

export interface SupplierOption {
  id: string;
  name: string;
  phone: string;
  balance: number;
}

export type PaymentMode = "full" | "partial" | "credit";

export interface ReviewState {
  kind: PurchaseKind;
  supplier: SupplierChoice;
  vendorName: string;
  invoiceNumber: string;
  invoiceDate: string;
  lines: ReviewLine[];
  costBasis: CostBasis;
  updateCost: boolean;
  paymentMode: PaymentMode;
  paymentAmount: number | null;
  totalsConfirmed: boolean;
  forceDuplicate: boolean;
}

export function toReviewLine(l: ScanLine): ReviewLine {
  const m = l.match;
  return {
    key: l.id,
    lineId: l.id,
    rawName: l.raw_name,
    quantity: l.quantity,
    unitPrice: l.unit_price,
    packSize: safePack(l.pack_size),
    product: m.status === "matched" && m.product ? { type: "existing", ...m.product } : null,
    flags: l.flags,
    confirmed: false,
    matchStatus: m.status,
    candidates: m.candidates,
    library: m.library,
    box: l.box,
  };
}

export function initReview(
  scan: InvoiceScan,
  opts: { suppliers: SupplierOption[]; preselectSupplierId?: string | null; costBasis: CostBasis }
): ReviewState {
  const preselected = opts.preselectSupplierId
    ? opts.suppliers.find((s) => s.id === opts.preselectSupplierId)
    : undefined;
  const matchedId = preselected?.id ?? scan.supplier_match?.supplier_id ?? null;
  const supplier: SupplierChoice = matchedId
    ? { mode: "existing", id: matchedId }
    : { mode: "none" };
  const kind: PurchaseKind = preselected ? "supplier" : matchedId ? "supplier" : "direct";
  const h = scan.header;
  return {
    kind: preselected || scan.kind_suggestion === "supplier" ? kind : "direct",
    supplier,
    vendorName: h.supplier_name ?? "",
    invoiceNumber: h.invoice_number ?? "",
    invoiceDate: h.invoice_date ?? "",
    lines: scan.lines.map(toReviewLine),
    costBasis: opts.costBasis,
    updateCost: true,
    paymentMode: "full",
    paymentAmount: null,
    totalsConfirmed: false,
    forceDuplicate: false,
  };
}

/** Cost per sale unit of a line in the review's basis, or null when the price is unknown. */
export function reviewLineCost(scan: Pick<InvoiceScan, "header" | "checks">, s: ReviewState, l: ReviewLine): number | null {
  if (l.unitPrice == null || !Number.isFinite(l.unitPrice) || l.unitPrice < 0) return null;
  return costPerUnit(l.unitPrice, l.packSize, printedBasis(scan), s.costBasis, tvaRatePercent(scan.header));
}

export function reviewLineUnits(l: ReviewLine): number {
  return l.quantity == null ? 0 : unitQuantity(l.quantity, l.packSize);
}

export function reviewLineTotal(scan: Pick<InvoiceScan, "header" | "checks">, s: ReviewState, l: ReviewLine): number {
  const cost = reviewLineCost(scan, s, l);
  return cost == null || l.quantity == null ? 0 : lineTotal(l.quantity, l.packSize, cost);
}

export function reviewTotal(scan: Pick<InvoiceScan, "header" | "checks">, s: ReviewState): number {
  return sumMoney(s.lines.map((l) => reviewLineTotal(scan, s, l)));
}

export type LineIssue = "no_product" | "no_qty" | "no_cost" | "unconfirmed" | "no_title";

export function lineIssues(l: ReviewLine): LineIssue[] {
  const out: LineIssue[] = [];
  if (!l.product) out.push("no_product");
  else if (l.product.type === "new" && !l.product.title.trim()) out.push("no_title");
  if (!(positive(l.quantity) > 0)) out.push("no_qty");
  if (l.unitPrice == null || !Number.isFinite(l.unitPrice) || l.unitPrice < 0) out.push("no_cost");
  if (l.flags.length > 0 && !l.confirmed) out.push("unconfirmed");
  return out;
}

export type SaveBlocker =
  | "no_lines"
  | "line_issues"
  | "totals_unconfirmed"
  | "duplicate_unconfirmed"
  | "no_supplier"
  | "supplier_details"
  | "payment_amount";

export function paidNow(s: ReviewState, total: number): number {
  if (s.kind !== "supplier") return total;
  if (s.paymentMode === "full") return total;
  if (s.paymentMode === "credit") return 0;
  return roundMoney(Math.min(Math.max(s.paymentAmount ?? 0, 0), total));
}

/** Why Save is disabled (empty = allowed). */
export function saveBlockers(scan: InvoiceScan, s: ReviewState): SaveBlocker[] {
  const out: SaveBlocker[] = [];
  if (s.lines.length === 0) out.push("no_lines");
  if (s.lines.some((l) => lineIssues(l).length > 0)) out.push("line_issues");
  if (scan.checks.lines_match_total === false && !s.totalsConfirmed) out.push("totals_unconfirmed");
  if (scan.checks.duplicate && !s.forceDuplicate) out.push("duplicate_unconfirmed");
  if (s.kind === "supplier") {
    if (s.supplier.mode === "none") out.push("no_supplier");
    else if (s.supplier.mode === "new" && (!s.supplier.name.trim() || !s.supplier.phone.trim())) {
      out.push("supplier_details");
    }
    if (s.paymentMode === "partial") {
      const total = reviewTotal(scan, s);
      const a = s.paymentAmount ?? 0;
      if (!(a > 0) || a > total) out.push("payment_amount");
    }
  }
  return out;
}

const trimOrNull = (v: string) => (v.trim() === "" ? null : v.trim());

/** The SaveBody for blink-server; call only when `saveBlockers` is empty. */
export function buildSaveBody(scan: InvoiceScan, s: ReviewState): SaveBody {
  const lines: SaveLine[] = s.lines.map((l) => {
    const p = l.product!;
    return {
      line_id: l.lineId,
      raw_name: trimOrNull(l.rawName),
      pack_size: l.packSize,
      product:
        p.type === "existing"
          ? { type: "existing", product_id: p.id }
          : p.type === "library"
            ? { type: "library", library_id: p.library_id, pos_price: p.pos_price }
            : { type: "new", title: p.title.trim(), pos_price: p.pos_price },
      quantity: reviewLineUnits(l),
      cost_price: reviewLineCost(scan, s, l) ?? 0,
      update_cost: s.updateCost,
    };
  });
  const body: SaveBody = {
    kind: s.kind,
    invoice_number: trimOrNull(s.invoiceNumber),
    invoice_date: trimOrNull(s.invoiceDate),
    lines,
  };
  if (s.forceDuplicate) body.force_duplicate = true;
  if (s.kind === "supplier") {
    if (s.supplier.mode === "existing") body.supplier_id = s.supplier.id;
    else if (s.supplier.mode === "new") {
      body.new_supplier = {
        name: s.supplier.name.trim(),
        phone: s.supplier.phone.trim(),
        tax_id: trimOrNull(s.supplier.taxId),
      };
    }
    body.payment =
      s.paymentMode === "partial"
        ? { mode: "partial", amount: roundMoney(s.paymentAmount ?? 0) }
        : { mode: s.paymentMode };
  } else {
    body.vendor_name = trimOrNull(s.vendorName);
  }
  return body;
}

export interface ReviewCounts {
  matched: number;
  check: number;
  created: number;
}

/** Header chips: lines resolved to a store product, lines still to pick, products to be created. */
export function reviewCounts(s: ReviewState): ReviewCounts {
  let matched = 0;
  let check = 0;
  let created = 0;
  for (const l of s.lines) {
    if (!l.product) check++;
    else if (l.product.type === "existing") {
      if (lineIssues(l).includes("unconfirmed")) check++;
      else matched++;
    } else created++;
  }
  return { matched, check, created };
}

let added = 0;
/** A blank line the merchant adds for something the scan missed. */
export function blankLine(): ReviewLine {
  added += 1;
  return {
    key: `x${added}`,
    lineId: null,
    rawName: "",
    quantity: 1,
    unitPrice: null,
    packSize: 1,
    product: null,
    flags: [],
    confirmed: true,
    matchStatus: "manual",
    candidates: [],
    library: null,
    box: null,
  };
}
