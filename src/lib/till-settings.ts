/**
 * The till's own settings: keys of `stores.pos_settings` (contract: till_price_edit, till_max_discount_percent,
 * scale_enabled, scale_prefixes, scale_value, till_favorites, till_require_session). Pure, so the till (offline, from the local copy of the
 * store row), the settings page and the tests all read them the same way, with the same defaults.
 */
export const MAX_FAVORITES = 40;
export const DEFAULT_SCALE_PREFIX = "20";

export type PriceEditMode = "managers" | "everyone";
export type ScaleValueKind = "weight" | "price";

export interface TillSettings {
  /** Who may give a line discount / change a line's price: owner and manager always; a cashier only on "everyone". */
  priceEdit: PriceEditMode;
  /** The largest line discount a CASHIER may give (percent, 0-100). */
  maxDiscountPercent: number;
  scaleEnabled: boolean;
  /** Two-digit prefixes (20-29) of scale barcodes. */
  scalePrefixes: string[];
  scaleValue: ScaleValueKind;
  /** Product ids pinned on the till, in the order they were pinned. */
  favorites: string[];
  /** No sale unless this till's cash drawer is open (`till_require_session`). */
  requireSession: boolean;
}

export const DEFAULT_TILL_SETTINGS: TillSettings = {
  priceEdit: "managers",
  maxDiscountPercent: 100,
  scaleEnabled: false,
  scalePrefixes: [DEFAULT_SCALE_PREFIX],
  scaleValue: "weight",
  favorites: [],
  requireSession: false,
};

/** "20, 21,x,35,20" -> ["20", "21"]: only two digits between 20 and 29, once each. */
export function parsePrefixes(raw: unknown): string[] {
  const parts = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[,\s;]+/) : [];
  const out: string[] = [];
  for (const p of parts) {
    const s = String(p).trim();
    if (/^2\d$/.test(s) && !out.includes(s)) out.push(s);
  }
  return out;
}

/** What the till uses from the raw `pos_settings` of the store row (missing or odd values fall back to the defaults). */
export function normalizeTillSettings(raw: Record<string, unknown> | null | undefined): TillSettings {
  const s = raw ?? {};
  const pct = Number(s.till_max_discount_percent);
  const prefixes = s.scale_prefixes === undefined ? [DEFAULT_SCALE_PREFIX] : parsePrefixes(s.scale_prefixes);
  const favs = Array.isArray(s.till_favorites) ? s.till_favorites.filter((v): v is string => typeof v === "string" && v !== "") : [];
  return {
    priceEdit: s.till_price_edit === "everyone" ? "everyone" : "managers",
    maxDiscountPercent: s.till_max_discount_percent === undefined || s.till_max_discount_percent === null || !Number.isFinite(pct) ? 100 : Math.min(100, Math.max(0, Math.round(pct))),
    scaleEnabled: s.scale_enabled === true,
    scalePrefixes: prefixes,
    scaleValue: s.scale_value === "price" ? "price" : "weight",
    favorites: [...new Set(favs)].slice(0, MAX_FAVORITES),
    requireSession: s.till_require_session === true,
  };
}

/** The `PUT /pos/settings` body (snake_case contract keys) for the fields given. */
export function tillSettingsBody(patch: Partial<TillSettings>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (patch.priceEdit !== undefined) body.till_price_edit = patch.priceEdit;
  if (patch.maxDiscountPercent !== undefined) body.till_max_discount_percent = Math.min(100, Math.max(0, Math.round(patch.maxDiscountPercent)));
  if (patch.scaleEnabled !== undefined) body.scale_enabled = patch.scaleEnabled;
  if (patch.scalePrefixes !== undefined) body.scale_prefixes = patch.scalePrefixes.join(",");
  if (patch.scaleValue !== undefined) body.scale_value = patch.scaleValue;
  if (patch.favorites !== undefined) body.till_favorites = patch.favorites.slice(0, MAX_FAVORITES);
  if (patch.requireSession !== undefined) body.till_require_session = patch.requireSession;
  return body;
}

/** The same patch as raw `pos_settings` keys, to keep the till's local copy of the store row right while a save waits. */
export const tillSettingsAsRaw = tillSettingsBody;

/** The favourites after pinning / unpinning a product: pinned last, never twice, at most `MAX_FAVORITES` (a full list refuses). */
export function toggleFavorite(favorites: readonly string[], productId: string): { favorites: string[]; changed: boolean; full: boolean } {
  if (favorites.includes(productId)) return { favorites: favorites.filter((id) => id !== productId), changed: true, full: false };
  if (favorites.length >= MAX_FAVORITES) return { favorites: [...favorites], changed: false, full: true };
  return { favorites: [...favorites, productId], changed: true, full: false };
}
