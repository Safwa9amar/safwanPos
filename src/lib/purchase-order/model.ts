import { normalizeSearch } from "@/lib/search-normalize";
import { roundMoney, sumMoney } from "@/lib/money";
import type { PaymentMode, PurchasePayment, PurchaseProduct } from "@/lib/blink/types/purchase-order";

/** Pure logic of the new-purchase-order screen (no React, no I/O). */

export type LineOrigin = "store" | "library" | "new";

export interface PoLine {
  productId: string;
  name: string;
  image: string | null;
  barcode: string | null;
  quantity: number;
  costPrice: number;
  /** Last cost from the chosen supplier; null when never bought from them. */
  lastCost: number | null;
  /** Stock when the line was added. */
  stock: number;
  unit: string;
  origin: LineOrigin;
}

// ─── Barcode intent ─────────────────────────────────────────────────
export type QueryIntent = { kind: "empty" } | { kind: "scan"; code: string } | { kind: "search"; q: string };

/** A scanner (keyboard wedge) types digits then Enter: 6-14 digits is a scan, anything else a search. */
export const SCAN_MIN = 6;
export const SCAN_MAX = 14;

export function detectIntent(raw: string): QueryIntent {
  const folded = normalizeSearch(raw).replace(/\s+/g, "");
  if (!folded) return { kind: "empty" };
  if (new RegExp(`^\\d{${SCAN_MIN},${SCAN_MAX}}$`).test(folded)) return { kind: "scan", code: folded };
  return { kind: "search", q: raw.trim() };
}

// ─── Lines ──────────────────────────────────────────────────────────
/** Cost to start a line at: last cost from this supplier, else the product's cost, else 0. */
export const startingCost = (p: Pick<PurchaseProduct, "lastCost" | "costPrice">): number => p.lastCost ?? p.costPrice ?? 0;

export function lineFromProduct(p: PurchaseProduct, origin: LineOrigin = "store"): PoLine {
  return {
    productId: p.id,
    name: p.name,
    image: p.image,
    barcode: p.barcode,
    quantity: 1,
    costPrice: startingCost(p),
    lastCost: p.lastCost,
    stock: p.stock,
    unit: p.unit,
    origin,
  };
}

/** Adds a line, or +qty on the existing line for the same product (kept in place). New lines go first. */
export function addOrMergeLine(lines: PoLine[], line: PoLine, qty = 1): { lines: PoLine[]; quantity: number } {
  const i = lines.findIndex((l) => l.productId === line.productId);
  if (i >= 0) {
    const quantity = lines[i].quantity + qty;
    return { lines: lines.map((l, j) => (j === i ? { ...l, quantity } : l)), quantity };
  }
  return { lines: [{ ...line, quantity: qty }, ...lines], quantity: qty };
}

export function updateLine(lines: PoLine[], productId: string, patch: Partial<Pick<PoLine, "quantity" | "costPrice">>): PoLine[] {
  return lines.map((l) => (l.productId === productId ? { ...l, ...patch } : l));
}

/** Stepper: never below 1 (use the remove button to drop a line). */
export const stepQuantity = (q: number, delta: number): number => Math.max(1, roundQty(q + delta));
const roundQty = (n: number) => Math.round(n * 1000) / 1000;

export function orderTotals(lines: PoLine[]): { total: number; units: number; count: number } {
  return {
    total: sumMoney(lines.map((l) => l.quantity * l.costPrice)),
    units: roundQty(lines.reduce((s, l) => s + l.quantity, 0)),
    count: lines.length,
  };
}

export const lineTotal = (l: Pick<PoLine, "quantity" | "costPrice">): number => roundMoney(l.quantity * l.costPrice);
export const stockAfter = (l: Pick<PoLine, "stock" | "quantity">): number => roundQty(l.stock + l.quantity);

// ─── Cost trend ─────────────────────────────────────────────────────
export type CostTrend = "up" | "down" | "same" | null;
export function costTrend(cost: number, last: number | null): CostTrend {
  if (last == null) return null;
  const a = roundMoney(cost);
  const b = roundMoney(last);
  return a > b ? "up" : a < b ? "down" : "same";
}

// ─── Payment (only with "Received now") ─────────────────────────────
export type PaymentCheck = { ok: true; payment: PurchasePayment } | { ok: false; reason: "amount_required" | "amount_too_high" };

export function validatePayment(mode: PaymentMode, amountRaw: number | string | null | undefined, total: number): PaymentCheck {
  if (mode === "credit") return { ok: true, payment: { mode } };
  if (mode === "full") return { ok: true, payment: { mode } };
  const amount = roundMoney(Number(amountRaw));
  if (!(amount > 0)) return { ok: false, reason: "amount_required" };
  if (amount > roundMoney(total)) return { ok: false, reason: "amount_too_high" };
  return { ok: true, payment: { mode, amount } };
}

/** What the shop owes the supplier after this order and payment. */
export function balanceAfter(owedBefore: number, total: number, mode: PaymentMode, amount: number): number {
  const paid = mode === "full" ? total : mode === "partial" ? Math.min(Math.max(amount, 0), total) : 0;
  return roundMoney(owedBefore + total - paid);
}

// ─── Keyboard ───────────────────────────────────────────────────────
/** ↑/↓ over `len` results; -1 = nothing chosen. Clamped (no wrap) so Enter never jumps unexpectedly. */
export function moveSelection(index: number, delta: 1 | -1, len: number): number {
  if (len <= 0) return -1;
  if (index < 0) return delta === 1 ? 0 : len - 1;
  return Math.min(len - 1, Math.max(0, index + delta));
}

/** True when a printable digit typed outside any field should be redirected to the search box (scanner lost focus). */
export function isScannerChar(key: string): boolean {
  return key.length === 1 && /[0-9٠-٩۰-۹]/.test(key);
}

// ─── Draft (per-supplier localStorage) ──────────────────────────────
export interface PoDraft {
  v: 2;
  supplierId: string;
  expectedDeliveryDate?: string;
  notes?: string;
  items: PoLine[];
}

/** Lines from a stored draft; accepts the older `{ productId, name, quantity, costPrice }` shape. Bad rows are dropped. */
export function restoreDraftLines(raw: unknown): PoLine[] {
  if (!Array.isArray(raw)) return [];
  const out: PoLine[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const quantity = Number(o.quantity);
    const costPrice = Number(o.costPrice);
    if (typeof o.productId !== "string" || !o.productId || !(quantity > 0) || !Number.isFinite(costPrice)) continue;
    out.push({
      productId: o.productId,
      name: typeof o.name === "string" ? o.name : "",
      image: typeof o.image === "string" ? o.image : null,
      barcode: typeof o.barcode === "string" ? o.barcode : null,
      quantity,
      costPrice: Math.max(0, costPrice),
      lastCost: typeof o.lastCost === "number" ? o.lastCost : null,
      stock: Number.isFinite(Number(o.stock)) ? Number(o.stock) : 0,
      unit: typeof o.unit === "string" ? o.unit : "each",
      origin: o.origin === "library" || o.origin === "new" ? o.origin : "store",
    });
  }
  return out;
}
