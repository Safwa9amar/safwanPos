// Pure logic of a stock count (an inventory check): what to count, the counted quantities, the differences
// against the stock NOW, and the one adjustment per difference. No database, no React: unit-tested.
// The differences are applied with the existing `stock.adjust` operation (a difference in or out), never "set stock to N".
import { getStockLevel } from "@/app/inventory/stock-level";
import type { AdjustStockBody } from "@/lib/blink/types/inventory";
import { ADJUST_IN_REASONS, ADJUST_OUT_REASONS } from "@/lib/inventory";

export type CountScope = { kind: "all" } | { kind: "category"; category: string } | { kind: "low" };

/** The fields of a product a count needs. */
export interface CountProduct {
  id: string;
  name: string;
  barcodes: string[];
  stock: number;
  minStock: number;
  /** Till price. */
  price: number;
  unit: string;
  image: string | null;
  category: string;
}

export type CountPhase = "count" | "review" | "summary";

export interface AppliedLine {
  /** Units added (+) or removed (-). */
  diff: number;
  /** diff x till price. */
  value: number;
  reason: string;
}

/** What is saved on this PC while counting. */
export interface CountSession {
  version: 1;
  storeId: string;
  startedAt: string;
  scope: CountScope;
  blind: boolean;
  phase: CountPhase;
  note: string;
  /** The products in scope, in list order, with the stock expected when the count started. */
  items: { id: string; expected: number }[];
  /** Counted quantity per product; a product missing here is "not counted" (not the same as 0). */
  counted: Record<string, number>;
  /** Reason chosen by hand per product (otherwise it follows the difference). */
  reasons: Record<string, string>;
  /** Differences already sent, so a retry never applies them twice. */
  applied: Record<string, AppliedLine>;
}

export const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** Products in scope: everything, one category, or those low / out / negative. */
export function buildScope(products: CountProduct[], scope: CountScope): CountProduct[] {
  switch (scope.kind) {
    case "all":
      return products;
    case "category":
      return products.filter((p) => p.category === scope.category);
    case "low":
      return products.filter((p) => getStockLevel({ stock: p.stock, minStock: p.minStock }) !== "ok");
  }
}

export function startSession(input: { products: CountProduct[]; scope: CountScope; blind: boolean; storeId: string; now: Date }): CountSession {
  return {
    version: 1,
    storeId: input.storeId,
    startedAt: input.now.toISOString(),
    scope: input.scope,
    blind: input.blind,
    phase: "count",
    note: "",
    items: buildScope(input.products, input.scope).map((p) => ({ id: p.id, expected: p.stock })),
    counted: {},
    reasons: {},
    applied: {},
  };
}

const clampQty = (q: number) => (Number.isFinite(q) && q > 0 ? round3(q) : 0);

/** Set a product's counted quantity (null = back to "not counted"). Products outside the count are ignored. */
export function setCounted(s: CountSession, id: string, qty: number | null): CountSession {
  if (!s.items.some((i) => i.id === id)) return s;
  const counted = { ...s.counted };
  if (qty === null) delete counted[id];
  else counted[id] = clampQty(qty);
  return { ...s, counted };
}

/** A scan: +1 on the counted quantity ("not counted" counts as 0). */
export function addOne(s: CountSession, id: string): CountSession {
  return setCounted(s, id, round3((s.counted[id] ?? 0) + 1));
}

/** Every product not touched becomes counted 0. */
export function markRestAsZero(s: CountSession): CountSession {
  const counted = { ...s.counted };
  for (const i of s.items) if (counted[i.id] === undefined) counted[i.id] = 0;
  return { ...s, counted };
}

export function progress(s: CountSession): { counted: number; total: number } {
  return { counted: s.items.filter((i) => s.counted[i.id] !== undefined).length, total: s.items.length };
}

export const defaultReason = (diff: number): string => (diff > 0 ? "found" : "lost");

/** The reasons an adjustment in this direction accepts. */
export const reasonsFor = (diff: number): readonly string[] => (diff > 0 ? ADJUST_IN_REASONS : ADJUST_OUT_REASONS);

/** The chosen reason when it fits the direction, else the default one. */
export function resolveReason(chosen: string | undefined, diff: number): string {
  return chosen && reasonsFor(diff).includes(chosen) ? chosen : defaultReason(diff);
}

export interface DiffRow {
  id: string;
  name: string;
  unit: string;
  image: string | null;
  barcode: string;
  /** Stock when the count started. */
  expected: number;
  /** Stock now. */
  now: number;
  counted: number;
  /** counted - now: what the adjustment changes. */
  diff: number;
  /** diff x till price. */
  value: number;
  /** Sales or other changes happened since the count started. */
  changedSince: boolean;
  reason: string;
}

/**
 * The products whose counted quantity differs from the stock NOW (live), in count order. Products not counted,
 * products that no longer exist and products already applied are left out.
 */
export function diffRows(s: CountSession, live: CountProduct[]): DiffRow[] {
  const byId = new Map(live.map((p) => [p.id, p]));
  const rows: DiffRow[] = [];
  for (const item of s.items) {
    const counted = s.counted[item.id];
    const p = byId.get(item.id);
    if (counted === undefined || !p || s.applied[item.id]) continue;
    const diff = round3(counted - p.stock);
    if (diff === 0) continue;
    rows.push({
      id: p.id,
      name: p.name,
      unit: p.unit,
      image: p.image,
      barcode: p.barcodes[0] ?? "",
      expected: item.expected,
      now: p.stock,
      counted,
      diff,
      value: round3(diff * p.price),
      changedSince: round3(item.expected - p.stock) !== 0,
      reason: resolveReason(s.reasons[item.id], diff),
    });
  }
  return rows;
}

export interface Totals {
  surplusUnits: number;
  shortageUnits: number;
  surplusValue: number;
  /** Positive number: the value of what is missing. */
  shortageValue: number;
}

/** Totals of differences (rows or applied lines): surplus and shortage kept apart, shortage as a positive amount. */
export function totals(lines: { diff: number; value: number }[]): Totals {
  let surplusUnits = 0, shortageUnits = 0, surplusValue = 0, shortageValue = 0;
  for (const l of lines) {
    if (l.diff > 0) {
      surplusUnits += l.diff;
      surplusValue += l.value;
    } else {
      shortageUnits += -l.diff;
      shortageValue += -l.value;
    }
  }
  return { surplusUnits: round3(surplusUnits), shortageUnits: round3(shortageUnits), surplusValue: round3(surplusValue), shortageValue: round3(shortageValue) };
}

/**
 * The adjustment for one product, from its stock right now (read just before sending, because a sale may have
 * happened since the review). null when nothing is left to change.
 */
export function adjustmentFor(counted: number, stockNow: number, reason: string, note: string): { diff: number; body: AdjustStockBody } | null {
  const diff = round3(counted - stockNow);
  if (diff === 0) return null;
  const noteField = note.trim() ? { note: note.trim().slice(0, 300) } : {};
  const r = resolveReason(reason, diff);
  const body: AdjustStockBody =
    diff > 0
      ? { direction: "in", qty: diff, sub_reason: r as (typeof ADJUST_IN_REASONS)[number], ...noteField }
      : { direction: "out", qty: -diff, sub_reason: r as (typeof ADJUST_OUT_REASONS)[number], ...noteField };
  return { diff, body };
}

export function markApplied(s: CountSession, id: string, line: AppliedLine): CountSession {
  return { ...s, applied: { ...s.applied, [id]: line } };
}

/** A saved session is offered for resuming only when it is well formed and belongs to this store. */
export function parseSession(raw: unknown, storeId: string): CountSession | null {
  const s = raw as Partial<CountSession> | null | undefined;
  if (!s || typeof s !== "object" || s.version !== 1 || s.storeId !== storeId) return null;
  if (!Array.isArray(s.items) || !s.counted || !s.applied || !s.reasons || !s.scope) return null;
  if (s.phase !== "count" && s.phase !== "review" && s.phase !== "summary") return null;
  return s as CountSession;
}

export type EntryState = { kind: "start" } | { kind: "resume"; session: CountSession };
/** What the entry screen offers: resume / discard when a count is saved, else a fresh start. */
export const entryState = (saved: unknown, storeId: string): EntryState => {
  const session = parseSession(saved, storeId);
  return session ? { kind: "resume", session } : { kind: "start" };
};
