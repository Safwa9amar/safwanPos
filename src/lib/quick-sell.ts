// Quick sell: `3 * cannete`, `10x eggs`, `cannete x3`, `0,5 * تفاح` typed in the search palette or the till's scan box
// means "this many of the best matching product". Pure, so it is unit-tested.
import { isWeightedUnit } from "@/lib/blink/types/catalog";
import { SALE_LIMITS } from "@/lib/offline/sale";
import { smartFind, type Findable } from "@/lib/smart-find";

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

/* ------------------------------------------------------------------------------------------------------------------ basket */

export const MAX_BASKET_ITEMS = 30;

export interface QuickBasketItem extends QuickSell {
  /** The text of this item as typed (normalised), so it can be taken out of the input again. */
  raw: string;
}

export interface QuickBasket {
  /** Every item, in order (at most 30). */
  items: QuickBasketItem[];
  /** The item being typed: the last one. */
  current: QuickBasketItem;
  /** A last item still too short to be one (`+ c`), kept so it is not lost when other items are taken out. Usually "". */
  tail: string;
  /** True when the text is the bare form only: no `*`, `x`, `×` and no `+` (`3 coca 0.5 lentil`). */
  bare: boolean;
}

const NUM_TOKEN = /^\d+(?:[.,]\d+)?$/;
const NUMX_TOKEN = /^(\d+(?:[.,]\d+)?)[xX]$/;
const isX = (t: string | undefined) => t === "x" || t === "X";

interface RawItem {
  quantity: string; // "" = no quantity typed (counts as 1)
  term: string;
  raw: string;
  explicit: boolean;
}

/** A number token (`3`, `0.5`, or `3x`) starts a new item only after at least one name word and only when a name word follows it. */
function nameFollows(tokens: string[], i: number): boolean {
  let j = i + 1;
  while (j < tokens.length && (tokens[j] === "*" || isX(tokens[j]))) j++;
  return j < tokens.length && !NUM_TOKEN.test(tokens[j]) && !NUMX_TOKEN.test(tokens[j]);
}

/** One `+`-separated segment starting with its quantity (`3 * coca`, `3x coca`, `3 coca 0.5 lentil`): one or more items, or null. */
function leadingItems(tokens: string[]): RawItem[] | null {
  if (!NUM_TOKEN.test(tokens[0]) && !NUMX_TOKEN.test(tokens[0])) return null;
  const out: RawItem[] = [];
  let i = 0;
  while (i < tokens.length) {
    const start = i;
    const first = tokens[i];
    let quantity: string;
    let explicit = false;
    const glued = NUMX_TOKEN.exec(first);
    if (glued) {
      quantity = glued[1];
      explicit = true;
      i++;
    } else {
      quantity = first;
      i++;
      if (tokens[i] === "*" || isX(tokens[i])) {
        explicit = true;
        i++;
      }
    }
    const words: string[] = [];
    while (i < tokens.length) {
      const t = tokens[i];
      if (words.length > 0 && (NUM_TOKEN.test(t) || NUMX_TOKEN.test(t)) && nameFollows(tokens, i)) break;
      if (t !== "*") words.push(t);
      i++;
    }
    out.push({ quantity, term: words.join(" "), raw: tokens.slice(start, i).join(" "), explicit });
  }
  return out;
}

/** One segment that does not start with a quantity: `coca * 3`, `coca x3` (trailing forms), else no quantity at all. */
function trailingItem(seg: string): RawItem {
  for (const re of [TRAIL_SYMBOL, TRAIL_X]) {
    const m = re.exec(seg);
    if (m) return { quantity: m[2], term: m[1], raw: seg, explicit: true };
  }
  return { quantity: "", term: seg, raw: seg, explicit: false };
}

/**
 * Several products in one text (the shop owner types `3 * coca + 10 chips + 0.5 * lentile`, or `3 coca 0.5 lentil`).
 *
 * Rules:
 *  - `+` always separates items. Each segment is one item written `3 * coca`, `3x coca`, `coca * 3`, `coca x3` or bare `3 coca`.
 *  - Without `+` a segment may hold several items: a new item starts at a number token (`3`, `0.5`, `3x`; Arabic digits are folded)
 *    that comes after at least one name word of the previous item AND is followed by a name word: `3 coca 0.5 lentil` is two
 *    items, `3 jus 1 litre` is two items (3 jus, 1 litre), while a trailing `3 coca 1` is ONE item named "coca 1".
 *  - A number glued to letters (`33cl`, `5L`, `1.5l`, `7up`) is a word of the name, never a quantity.
 *  - A segment that starts with a name must use `*`/`x` after it (`coca x3`). A name without any quantity is only accepted
 *    next to `+` when another item has a quantity (`3 coca + chips` = 3 coca, 1 chips). So a text that starts with a name and has
 *    no quantity form (`coca 33cl 2 chips`, `cannete`) is NOT a basket: it is a plain search.
 *  - Quantities within SALE_LIMITS, terms of at least 2 characters and not only digits, at most 30 items. The LAST item may be
 *    still too short while typing (`3 coca + c`): it is then ignored (kept in `tail`). Any other invalid item makes it a plain search.
 */
export function parseQuickBasket(text: string): QuickBasket | null {
  const s = foldDigits(text).replace(/\s+/g, " ").trim();
  if (!s) return null;
  const segments = s.split("+").map((x) => x.trim()).filter(Boolean);
  if (segments.length === 0) return null;
  const hasPlus = segments.length > 1 || s.includes("+");
  const raws: RawItem[] = [];
  for (const seg of segments) {
    const tokens = seg.replace(/[*×]/g, " * ").split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    raws.push(...(leadingItems(tokens) ?? [trailingItem(seg)]));
  }
  if (raws.length === 0 || raws.length > MAX_BASKET_ITEMS) return null;
  // A name without a quantity is only an item next to `+` and another item that has a quantity.
  if (!(hasPlus && raws.some((r) => r.quantity !== "")) && raws.some((r) => r.quantity === "")) return null;
  const items: QuickBasketItem[] = [];
  let tail = "";
  for (let k = 0; k < raws.length; k++) {
    const r = raws[k];
    const built = build(r.quantity === "" ? "1" : r.quantity, r.term);
    if (!built) {
      if (k === raws.length - 1 && items.length > 0) {
        tail = r.raw;
        break;
      }
      return null;
    }
    items.push({ ...built, raw: r.raw });
  }
  if (items.length === 0) return null;
  return { items, current: items[items.length - 1], tail, bare: !hasPlus && raws.every((r) => !r.explicit) };
}

/** The input text left once the item at `index` is taken out (`+`-joined, the unfinished tail kept). */
export function basketTextWithout(basket: QuickBasket, index: number): string {
  const parts = basket.items.filter((_, i) => i !== index).map((i) => i.raw);
  if (basket.tail) parts.push(basket.tail);
  return parts.join(" + ");
}

/**
 * `7 up`, `4 fromages`: the bare form clashes with product names that start with a number. True when the text is the bare form AND
 * the whole text, searched as a name, finds a product whose name/brand has the leading number as a token of its own: then it is a
 * plain search, not a quick sell. `describe` gives the product's searchable fields (name, brand...).
 */
export function preferPlainSearch<T>(text: string, products: readonly T[], describe: (p: T) => Findable): boolean {
  const basket = parseQuickBasket(text);
  if (!basket?.bare) return false;
  const lead = foldDigits(text).trim().split(/\s+/)[0].replace(",", ".");
  if (!NUM_TOKEN.test(lead) && !NUMX_TOKEN.test(lead)) return false;
  const whole = foldDigits(text).replace(/\s+/g, " ").trim();
  return smartFind(products as T[], whole, describe, 10).some((p) => {
    const f = describe(p);
    return [f.name, ...(f.also ?? [])].some(
      (field) => !!field && foldDigits(field).toLowerCase().split(/[^\p{L}\p{N}.,]+/u).some((w) => w.replace(",", ".") === lead),
    );
  });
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
