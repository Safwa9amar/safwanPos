// Pure model of the search palette: prefix filters, client-side intent hint,
// ranking of pages/actions, record quick actions, section assembly and the
// keyboard command mapping. No React, so it is unit-tested.
import { FEATURES } from "@/lib/features";
import {
  Boxes,
  Building2,
  Fingerprint,
  HandCoins,
  Landmark,
  Package,
  PackageCheck,
  ReceiptText,
  ShoppingCart,
  Truck,
  User,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import {
  SEARCH_KINDS,
  type HitActionId,
  type SearchHit,
  type SearchIntent,
  type SearchKind,
  type SearchResponse,
} from "@/lib/blink/types/search";
import { basketMatches, type BasketHighlight } from "@/lib/quick-basket";
import { parseQuickBasket, preferPlainSearch, type QuickBasket } from "@/lib/quick-sell";
import { normalizeSearch } from "@/lib/search-normalize";
import type { Findable } from "@/lib/smart-find";

/* ----------------------------------------------------------------- types */

export type Section = "sell" | "top" | "recent" | "actions" | "pages" | SearchKind;

export interface PaletteItem {
  id: string;
  section: Section;
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  /** Raw status code (translated by the row) or already-localised text. */
  status?: string;
  amount?: number;
  image?: string;
  fuzzy?: boolean;
  /** Primary navigation (Enter). */
  href?: string;
  /** Non-navigating primary (lock the till, switch store). */
  run?: { type: "lock" } | { type: "support" } | { type: "switch_store"; storeId: string };
  /** Peekable record. */
  record?: { kind: SearchKind; id: string };
  /** Secondary action (Cmd/Ctrl+Enter). */
  secondary?: { id: HitActionId | string; href: string };
  /** Normalised search text (pages and actions only). */
  haystack?: string;
  /** Quick-sell row: what Enter sells (`quantity` x `unitPrice` = `total`), and the stock on hand. */
  quickSell?: {
    quantity: number;
    unitPrice: number;
    total: number;
    stock: number;
    unit: string;
    /** Position of the typed item this row answers, and that item as typed (`3 * coca`). */
    itemIndex: number;
    typed: string;
    /** Several items are typed: the rows are grouped under each item. */
    multi: boolean;
  };
}

/** A till product as the quick sell sees it (read from the local catalog, so it works offline). */
export interface QuickSellProduct extends Findable {
  id: string;
  price: number;
  stock: number;
  unit: string;
}

const QUICK_SELL_LIMIT = 5;
const QUICK_SELL_EACH = 3;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** The deep link the till turns into a ready-to-confirm sale. */
export const quickSellHref = (productId: string, quantity: number) => `/pos?sell=${encodeURIComponent(productId)}&qty=${quantity}`;

/**
 * The basket typed in the palette (`3 * coca + 10 chips`, `3 coca 0.5 lentil`), or null for a plain search. The bare form that is really a
 * product name (`7 up`) stays a plain search when the catalog has such a product.
 */
export function quickBasketOf(text: string, products: readonly QuickSellProduct[] | null): QuickBasket | null {
  const basket = parseQuickBasket(text);
  if (!basket) return null;
  if (products && preferPlainSearch(text, products, (p) => p)) return null;
  return basket;
}

/** The text the palette searches for: the item being typed of a quick sell, else the text as typed. */
export function effectiveSearchText(text: string, quickSellAllowed: boolean, products: readonly QuickSellProduct[] | null = null): string {
  return (quickSellAllowed ? quickBasketOf(text, products)?.current.term : undefined) ?? text;
}

/** The row id of a quick-sell match: `sell:<item position>:<product id>` (the same product may answer two typed items). */
export const sellRowId = (itemIndex: number, productId: string) => `sell:${itemIndex}:${productId}`;

/** The typed item and product a quick-sell row stands for; null for any other row. */
export function sellHighlight(item: Pick<PaletteItem, "id" | "section"> | null | undefined): BasketHighlight | null {
  if (!item || item.section !== "sell") return null;
  const m = /^sell:(\d+):(.+)$/.exec(item.id);
  return m ? { index: Number(m[1]), productId: m[2] } : null;
}

/**
 * The "Quick sell" rows of EVERY typed item, in typed order (`3 * coca + 10 chips` lists the cocas, then the chips): up to 5 local
 * products for a single item, 3 per item for several, best first; [] when it is not a quick sell.
 */
export function quickSellItems(text: string, products: readonly QuickSellProduct[] | null): PaletteItem[] {
  const basket = products ? quickBasketOf(text, products) : null;
  if (!basket || !products) return [];
  const multi = basket.items.length > 1;
  return basketMatches(basket, products, QUICK_SELL_LIMIT, QUICK_SELL_EACH).map(({ index, item, product: p, quantity }) => ({
    id: sellRowId(index, p.id),
    section: "sell" as const,
    icon: ShoppingCart,
    title: p.name,
    href: quickSellHref(p.id, quantity),
    quickSell: { quantity, unitPrice: p.price, total: round2(quantity * p.price), stock: p.stock, unit: p.unit, itemIndex: index, typed: item.raw, multi },
  }));
}

/* ---------------------------------------------------------------- kinds */

/** Display order of the record groups. */
export const KIND_ORDER: SearchKind[] = [...SEARCH_KINDS];

export const KIND_ICON: Record<SearchKind, LucideIcon> = {
  product: Package,
  pack: Boxes,
  customer: User,
  sale: ReceiptText,
  order: PackageCheck,
  repair: Wrench,
  supplier: Truck,
  purchase_order: Building2,
  expense: Landmark,
};

export const INTENT_ICON: Record<Exclude<SearchIntent, "text">, LucideIcon> = {
  barcode: Fingerprint,
  phone: User,
  ref: HandCoins,
};

/* -------------------------------------------------------------- prefixes */

const ALL_PREFIXES: { key: string; kinds: SearchKind[]; labelKey: string }[] = [
  { key: "p", kinds: ["product"], labelKey: "search.groups.product" },
  { key: "k", kinds: ["pack"], labelKey: "search.groups.pack" },
  { key: "c", kinds: ["customer"], labelKey: "search.groups.customer" },
  { key: "s", kinds: ["sale"], labelKey: "search.groups.sale" },
  { key: "o", kinds: ["order"], labelKey: "search.groups.order" },
  { key: "r", kinds: ["repair"], labelKey: "search.groups.repair" },
  { key: "f", kinds: ["supplier", "purchase_order"], labelKey: "search.groups.supplier" },
  { key: "e", kinds: ["expense"], labelKey: "search.groups.expense" },
];

/** Filters offered in the palette (none for switched-off features, e.g. repairs). */
export const PREFIXES = ALL_PREFIXES.filter((p) => !(p.kinds.includes("repair") && !FEATURES.repairs));

export interface ParsedQuery {
  /** The text to search (prefix removed, trimmed). */
  text: string;
  prefix: string | null;
  kinds: SearchKind[] | undefined;
}

/** `p: iphone` / `c:ali` → prefix + text. A lone `x:` with no text still counts as a prefix. */
export function parseQuery(raw: string): ParsedQuery {
  const m = /^\s*([a-z]):\s*(.*)$/i.exec(raw);
  if (m) {
    const def = PREFIXES.find((p) => p.key === m[1].toLowerCase());
    if (def) return { text: m[2].trim(), prefix: def.key, kinds: def.kinds };
  }
  return { text: raw.trim(), prefix: null, kinds: undefined };
}

/* --------------------------------------------------------------- intent */

/** A quick client-side guess shown while the server request is in flight. */
export function detectIntent(text: string): SearchIntent {
  const n = normalizeSearch(text).replace(/[\s.\-()]/g, "");
  if (/^#\w+/.test(n)) return "ref";
  if (/^(?:\+?213|0)[5-7]\d{8}$/.test(n)) return "phone";
  if (/^\d{8,14}$/.test(n)) return "barcode";
  return "text";
}

/* -------------------------------------------------------------- ranking */

function tokenScore(hay: string, tk: string): number {
  if (hay === tk) return 4;
  if (hay.startsWith(tk)) return 3;
  if ((" " + hay).includes(" " + tk)) return 2;
  if (hay.includes(tk)) return 1;
  return 0;
}

/** 4 exact, 3 starts-with, 2 word-starts-with, 1 contains, 0 no match (every token must match). */
export function matchScore(haystack: string, normalizedQuery: string): number {
  if (!normalizedQuery) return 0;
  let min = 4;
  for (const tk of normalizedQuery.split(" ")) {
    const s = tokenScore(haystack, tk);
    if (!s) return 0;
    min = Math.min(min, s);
  }
  return min;
}

/** Items whose `haystack` matches, best first (stable), capped. */
export function filterStatic<T extends { haystack?: string }>(items: T[], rawQuery: string, limit = 6): T[] {
  const q = normalizeSearch(rawQuery);
  if (!q) return [];
  return items
    .map((item, i) => ({ item, i, s: matchScore(item.haystack ?? "", q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item);
}

/* ------------------------------------------------------ record -> item */

/** Where Cmd/Ctrl+Enter goes for a hit, per the spec table (only when the server offers it). */
export function secondaryFor(hit: Pick<SearchHit, "kind" | "id" | "actions" | "href">): PaletteItem["secondary"] {
  const has = (a: string) => (hit.actions as string[]).includes(a);
  const id = encodeURIComponent(hit.id);
  if (hit.kind === "product" && has("add_to_till")) return { id: "add_to_till", href: `/pos?add=${id}` };
  if (hit.kind === "pack" && has("add_to_till")) return { id: "add_to_till", href: `/pos?pack=${id}` };
  if (hit.kind === "customer" && has("record_payment")) {
    return { id: "record_payment", href: `/customers/${id}?pay=1` };
  }
  // There is no per-sale receipt route: the sales history opens the sale where it can be reprinted.
  if (hit.kind === "sale" && has("reprint")) return { id: "reprint", href: hit.href };
  return undefined;
}

export function hitToItem(hit: SearchHit, section: Section = hit.kind): PaletteItem {
  return {
    id: `${section}:${hit.kind}:${hit.id}`,
    section,
    icon: KIND_ICON[hit.kind],
    title: hit.title,
    subtitle: [hit.ref ? `#${hit.ref}` : null, hit.subtitle].filter(Boolean).join(" · "),
    status: hit.status,
    amount: hit.amount,
    image: hit.image,
    fuzzy: hit.fuzzy,
    href: hit.href,
    record: { kind: hit.kind, id: hit.id },
    secondary: secondaryFor(hit),
  };
}

/* ------------------------------------------------------------- assembly */

export interface AssembleInput {
  query: string;
  actions: PaletteItem[];
  pages: PaletteItem[];
  recentPages: PaletteItem[];
  recentRecords: PaletteItem[];
  /** Server response for exactly this query, or null (loading / unavailable). */
  response: SearchResponse | null;
  /** The local till catalog when this person may sell (quick sell); null/absent = no quick sell. */
  sellable?: readonly QuickSellProduct[] | null;
}

/** The flat, ordered list the palette renders and the keyboard walks. */
export function assembleItems({ query, actions, pages, recentPages, recentRecords, response, sellable = null }: AssembleInput): PaletteItem[] {
  const parsed = parseQuery(query);

  if (!parsed.text) {
    if (parsed.prefix) return []; // "p:" alone: the prefix help is shown
    return [
      ...recentRecords.map((i) => ({ ...i, section: "recent" as const })),
      ...recentPages.map((i) => ({ ...i, section: "recent" as const })),
      ...actions.slice(0, 6),
    ];
  }

  const out: PaletteItem[] = [];
  const seen = new Set<string>();
  // `3 * cannete`: the sellable matches come first, and the rest of the list is about "cannete".
  const sell = parsed.prefix ? [] : quickSellItems(parsed.text, sellable);
  const text = parsed.prefix ? parsed.text : effectiveSearchText(parsed.text, !!sellable, sellable);
  for (const item of sell) {
    out.push(item);
    const h = sellHighlight(item);
    if (h) seen.add(`product:${h.productId}`);
  }
  const top = response?.top ?? null;
  if (top && !seen.has(`${top.kind}:${top.id}`)) {
    out.push(hitToItem(top, "top"));
    seen.add(`${top.kind}:${top.id}`);
  }
  if (!parsed.prefix) {
    out.push(...filterStatic(actions, text, 4));
    out.push(...filterStatic(pages, text, 6));
  }
  const byKind = new Map(response?.groups.map((g) => [g.kind, g.hits]) ?? []);
  for (const kind of KIND_ORDER) {
    for (const hit of byKind.get(kind) ?? []) {
      const key = `${hit.kind}:${hit.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(hitToItem(hit, kind));
    }
  }
  return out;
}

/** Section order: top, actions, pages, record kinds, recent. Used to keep headings contiguous. */
export function isNewSection(items: PaletteItem[], idx: number): boolean {
  return idx === 0 || items[idx - 1].section !== items[idx].section;
}

/* ------------------------------------------------------------- keyboard */

export type PaletteCommand =
  | "next"
  | "prev"
  | "run"
  | "run_secondary"
  | "peek"
  | "add_item"
  | "close_peek"
  | "close"
  | "none";

export interface KeyInfo {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
}

export interface KeyContext {
  rtl: boolean;
  peekOpen: boolean;
  /** The caret is at the end of the input, so a horizontal arrow is free to leave it. */
  caretAtEnd: boolean;
  /** The active row can be peeked. */
  canPeek: boolean;
  /** A quick-sell basket is being typed and Tab adds an item to it (instead of peeking). */
  quickAdd?: boolean;
}

/** Maps a key press to a palette command (see the spec's keyboard model). */
export function keyCommand(e: KeyInfo, ctx: KeyContext): PaletteCommand {
  switch (e.key) {
    case "ArrowDown":
      return "next";
    case "ArrowUp":
      return "prev";
    case "Enter":
      return e.metaKey || e.ctrlKey ? "run_secondary" : "run";
    case "Escape":
      return ctx.peekOpen ? "close_peek" : "close";
    case "Tab":
      if (e.shiftKey) return ctx.peekOpen ? "close_peek" : "none";
      if (ctx.quickAdd) return "add_item";
      return ctx.canPeek ? "peek" : "none";
    case "ArrowRight":
    case "ArrowLeft": {
      const toward = ctx.rtl ? "ArrowLeft" : "ArrowRight"; // the side the peek sits on
      if (e.key === toward) return ctx.canPeek && ctx.caretAtEnd && !ctx.peekOpen ? "peek" : "none";
      return ctx.peekOpen ? "close_peek" : "none";
    }
    default:
      return "none";
  }
}

/** Wrapping move of the active index. */
export function moveIndex(current: number, length: number, dir: "next" | "prev"): number {
  if (length <= 0) return 0;
  const c = Math.min(Math.max(current, 0), length - 1);
  return dir === "next" ? (c + 1) % length : (c - 1 + length) % length;
}
