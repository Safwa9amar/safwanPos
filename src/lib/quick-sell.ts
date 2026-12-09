// Quick sell: `3 * cannete`, `10x eggs`, `cannete x3`, `0,5 * تفاح` typed in the search palette or the till's scan box
// means "this many of the best matching product". Pure, so it is unit-tested.
import { isWeightedUnit } from "@/lib/blink/types/catalog";
import { SALE_LIMITS } from "@/lib/offline/sale";

export interface QuickSell {
  quantity: number;
  /** What to look the product up by (a name, a brand...). At least 2 characters, never only digits. */
  term: string;
}

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
// `*` and `×` may touch the words and the number. The letter `x` is only a separator as a token of its own, or glued to the
// number at the edge of the text (`3x name`, `name x3`): `xbox 3` and `3 xbox` are plain names, not a quantity.
const LEAD_SYMBOL = new RegExp(String.raw`^${NUM}\s*[*×]\s*(.+)$`);
const LEAD_X = new RegExp(String.raw`^${NUM}\s*[xX]\s+(.+)$`);
const TRAIL_SYMBOL = new RegExp(String.raw`^(.+?)\s*[*×]\s*${NUM}$`);
const TRAIL_X = new RegExp(String.raw`^(.+?)\s+[xX]\s*${NUM}$`);

/** Arabic-Indic and Persian digits and the Arabic decimal mark to their ASCII form (letters are left alone). */
function foldDigits(text: string): string {
  return text
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".");
}

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

function build(rawQuantity: string, rawTerm: string): QuickSell | null {
  const quantity = round3(Number(rawQuantity.replace(",", ".")));
  if (!Number.isFinite(quantity) || quantity < SALE_LIMITS.minQuantity || quantity > SALE_LIMITS.maxQuantity) return null;
  const term = rawTerm.trim();
  if (Array.from(term).length < 2) return null;
  if (/^[\d\s.,]+$/.test(term)) return null; // `3*5`, `3*6111245`: numbers, not a product name
  return { quantity, term };
}

/** `{ quantity, term }` when the text is a quick sell, else null (a bare number, a barcode, a plain name...). */
export function parseQuickSell(text: string): QuickSell | null {
  const s = foldDigits(text).replace(/\s+/g, " ").trim();
  if (!s) return null;
  for (const [re, quantityFirst] of [[LEAD_SYMBOL, true], [LEAD_X, true], [TRAIL_SYMBOL, false], [TRAIL_X, false]] as const) {
    const m = re.exec(s);
    if (!m) continue;
    const found = quantityFirst ? build(m[1], m[2]) : build(m[2], m[1]);
    if (found) return found;
  }
  return null;
}

/** The quantity actually sold: a weighed product keeps its decimals, a whole-unit product is rounded to a whole unit of at least 1. */
export function quickSellQuantity(quantity: number, unit: string): number {
  if (!Number.isFinite(quantity) || quantity <= 0) return 1;
  const q = isWeightedUnit(unit) ? round3(quantity) : Math.max(1, Math.round(quantity));
  return Math.min(Math.max(q, SALE_LIMITS.minQuantity), SALE_LIMITS.maxQuantity);
}

export const MAX_CARTS = 9;

/**
 * Where a quick sale from the palette goes: the active cart when it is empty, a NEW cart when it already holds lines (never mixed
 * into a sale in progress), or nowhere when that needs a new cart and all of them are taken.
 */
export function quickSellTarget(carts: readonly { items: readonly unknown[] }[], activeIndex: number, max = MAX_CARTS): "active" | "new" | "full" {
  if ((carts[activeIndex]?.items.length ?? 0) === 0) return "active";
  return carts.length < max ? "new" : "full";
}
