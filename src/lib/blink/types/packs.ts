/**
 * Packs (bundles) view models for Blink POS.
 *
 * Wire = blink-server `/merchant/stores/{id}/packs`, `/merchant/packs/{id}`,
 * `/merchant/stores/{id}/pack-suggestions` (snake_case). Screens use the
 * camelCase view models below. Pure helpers only (no React / server-only) so
 * they are unit-testable; they mirror the Blink app
 * (`store/merchant/packs-store.ts`, `hooks/merchant-catalog-review.ts`) and the
 * server rules (`pack-review.ts`, `pack-pricing.ts`).
 */

// ─── Wire (API) rows ────────────────────────────────────────────────
export type PackStatus = "active" | "under_review" | "inactive" | "archived";

export interface ApiPackItem {
  product_id: string;
  quantity: number;
  qty_promo_enabled: boolean;
  buy_qty: number;
  get_qty: number;
}

export interface ApiPack {
  id: string;
  store_id: string;
  name: string;
  description: string | null;
  image: string | null;
  items: ApiPackItem[];
  discount_enabled: boolean;
  discount_percent: number;
  free_delivery: boolean;
  /** Absent on servers older than the channels change: treated as true. */
  sell_online?: boolean;
  /** Absent on older servers: treated as true. */
  sell_pos?: boolean;
  /** Till discount %; null / absent = the online discount. */
  pos_discount_percent?: number | null;
  status: PackStatus;
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
}

export type PackIdeaKind = "bought_together" | "top_sellers" | "category_multibuy" | "starter";

export interface ApiPackSuggestion {
  id: string;
  kind: PackIdeaKind;
  product_ids: string[];
  items: {
    product_id: string;
    name: string;
    image: string | null;
    unit_price: number;
    quantity: number;
    qty_promo_enabled: boolean;
    buy_qty: number;
    get_qty: number;
  }[];
  discount_percent: number;
  original_price: number;
  price: number;
  params: { category?: string; orders_count?: number };
}

/** The `store_products` columns the pack builder reads. */
export interface ApiPackProduct {
  id: string;
  title: string;
  price: number | string;
  image: string | null;
  photos?: string[] | null;
  unit: string | null;
  is_available: boolean;
}

// ─── View models ────────────────────────────────────────────────────
export interface PackItem {
  productId: string;
  quantity: number;
  qtyPromoEnabled: boolean;
  buyQty: number;
  getQty: number;
}

export interface Pack {
  id: string;
  name: string;
  description: string | null;
  image: string | null;
  items: PackItem[];
  discountEnabled: boolean;
  discountPercent: number;
  freeDelivery: boolean;
  /** Sold on the Blink app. */
  sellOnline: boolean;
  /** Sold at the till. */
  sellPos: boolean;
  /** Till discount %; null = same as the online discount. */
  posDiscountPercent: number | null;
  status: PackStatus;
  /** Staff note when Blink rejected / turned off the pack. */
  reviewNote: string | null;
  /** When Blink approved it (free-delivery packs need this to go live). */
  reviewedAt: string | null;
  createdAt: string;
  /** Echoed to detect a concurrent change (server 409 `stale`). */
  updatedAt: string;
}

export interface PackProduct {
  id: string;
  name: string;
  price: number;
  image: string | null;
  unit: string | null;
  isAvailable: boolean;
}

/** What the form edits / what the server receives (image already a URL). */
export interface PackDraft {
  name: string;
  description: string;
  image: string | null;
  items: PackItem[];
  discountEnabled: boolean;
  discountPercent: number;
  freeDelivery: boolean;
  sellOnline: boolean;
  sellPos: boolean;
  posDiscountPercent: number | null;
}

export interface PackIdea {
  id: string;
  kind: PackIdeaKind;
  items: (PackItem & { name: string; image: string | null; unitPrice: number })[];
  discountEnabled: boolean;
  discountPercent: number;
  originalPrice: number;
  price: number;
  category: string | null;
  ordersCount: number;
  /** 1-based position among ideas of the same kind (numbered titles). */
  nth: number;
  sameKind: number;
}

/** Server cap on the pack-level discount percentage. */
export const MAX_DISCOUNT_PERCENT = 90;

// ─── Mappers ────────────────────────────────────────────────────────
export function toPackItem(i: ApiPackItem): PackItem {
  return {
    productId: i.product_id,
    quantity: i.quantity,
    qtyPromoEnabled: !!i.qty_promo_enabled,
    buyQty: i.buy_qty,
    getQty: i.get_qty,
  };
}

export function toPack(p: ApiPack): Pack {
  return {
    id: p.id,
    name: p.name,
    description: p.description ?? null,
    image: p.image || null,
    items: (Array.isArray(p.items) ? p.items : []).map(toPackItem),
    discountEnabled: p.discount_enabled,
    discountPercent: p.discount_percent,
    freeDelivery: p.free_delivery,
    sellOnline: p.sell_online !== false,
    sellPos: p.sell_pos !== false,
    posDiscountPercent: typeof p.pos_discount_percent === "number" ? p.pos_discount_percent : null,
    status: p.status,
    reviewNote: p.review_note?.trim() || null,
    reviewedAt: p.reviewed_at ?? null,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  };
}

export function toPackProduct(p: ApiPackProduct): PackProduct {
  return {
    id: p.id,
    name: p.title,
    price: Number(p.price) || 0,
    image: p.image || p.photos?.[0] || null,
    unit: p.unit ?? null,
    isAvailable: p.is_available !== false,
  };
}

export const clampDiscount = (n: number): number =>
  Math.max(0, Math.min(MAX_DISCOUNT_PERCENT, Math.round(n) || 0));

export function toApiItem(i: PackItem): ApiPackItem {
  return {
    product_id: i.productId,
    quantity: Math.max(1, Math.round(i.quantity) || 1),
    qty_promo_enabled: i.qtyPromoEnabled,
    buy_qty: Math.max(0, Math.round(i.buyQty) || 0),
    get_qty: Math.max(0, Math.round(i.getQty) || 0),
  };
}

/** Draft → request body (shared by create and update; image already uploaded). */
export function toApiPackBody(d: PackDraft) {
  return {
    name: d.name.trim(),
    description: d.description.trim() || null,
    image: d.image,
    items: d.items.map(toApiItem),
    discount_enabled: d.discountEnabled,
    discount_percent: d.discountEnabled ? clampDiscount(d.discountPercent) : 0,
    free_delivery: d.freeDelivery,
    sell_online: d.sellOnline,
    sell_pos: d.sellPos,
    pos_discount_percent: d.posDiscountPercent == null ? null : clampDiscount(d.posDiscountPercent),
  };
}

export function packToDraft(p: Pack): PackDraft {
  return {
    name: p.name,
    description: p.description ?? "",
    image: p.image,
    items: p.items.map((i) => ({ ...i })),
    discountEnabled: p.discountEnabled,
    discountPercent: p.discountPercent,
    freeDelivery: p.freeDelivery,
    sellOnline: p.sellOnline,
    sellPos: p.sellPos,
    posDiscountPercent: p.posDiscountPercent,
  };
}

export const emptyDraft = (): PackDraft => ({
  name: "",
  description: "",
  image: null,
  items: [],
  discountEnabled: false,
  discountPercent: 10,
  freeDelivery: false,
  sellOnline: true,
  sellPos: true,
  posDiscountPercent: null,
});

/** Server ideas → view models (numbered per kind, like the app's `toPackIdeas`). */
export function toPackIdeas(suggestions: readonly ApiPackSuggestion[]): PackIdea[] {
  const totals = new Map<PackIdeaKind, number>();
  for (const s of suggestions) totals.set(s.kind, (totals.get(s.kind) ?? 0) + 1);
  const seen = new Map<PackIdeaKind, number>();
  return suggestions.map((s) => {
    const nth = (seen.get(s.kind) ?? 0) + 1;
    seen.set(s.kind, nth);
    return {
      id: s.id,
      kind: s.kind,
      items: s.items.map((i) => ({
        productId: i.product_id,
        quantity: i.quantity,
        qtyPromoEnabled: i.qty_promo_enabled,
        buyQty: i.buy_qty,
        getQty: i.get_qty,
        name: i.name,
        image: i.image ?? null,
        unitPrice: i.unit_price,
      })),
      discountEnabled: s.discount_percent > 0,
      discountPercent: s.discount_percent,
      originalPrice: s.original_price,
      price: s.price,
      category: s.params?.category?.trim() || null,
      ordersCount: s.params?.orders_count ?? 0,
      nth,
      sameKind: totals.get(s.kind) ?? 1,
    };
  });
}

export function ideaToDraft(idea: PackIdea, name: string): PackDraft {
  return {
    ...emptyDraft(),
    name,
    items: idea.items.map(({ productId, quantity, qtyPromoEnabled, buyQty, getQty }) => ({
      productId,
      quantity,
      qtyPromoEnabled,
      buyQty,
      getQty,
    })),
    discountEnabled: idea.discountEnabled,
    discountPercent: idea.discountPercent || 10,
  };
}

// ─── Pricing (mirrors the app's packs-store + server pack-pricing) ──
/** productId → live selling price. */
export type PriceMap = Record<string, number>;

export interface PackPricing {
  /** Σ units (charged). */
  totalItems: number;
  /** Σ price × quantity, before any discount. */
  original: number;
  /** Discount percent in effect (0 when off). */
  percent: number;
  discount: number;
  /** What one pack costs the customer (original − discount). */
  packPrice: number;
}

/**
 * Pack-level % discount only changes the price. Buy-X-get-Y units are given on
 * top and never charged, so they are informational (as on the server).
 */
export function packPricing(
  items: readonly Pick<PackItem, "productId" | "quantity">[],
  discountEnabled: boolean,
  discountPercent: number,
  prices: PriceMap
): PackPricing {
  const original =
    Math.round(items.reduce((s, i) => s + (prices[i.productId] ?? 0) * i.quantity, 0) * 100) / 100;
  const percent = discountEnabled && discountPercent > 0 ? discountPercent : 0;
  const discount = percent > 0 ? Math.round((original * percent) / 100) : 0;
  return {
    totalItems: items.reduce((s, i) => s + i.quantity, 0),
    original,
    percent,
    discount,
    packPrice: Math.round((original - discount) * 100) / 100,
  };
}

export interface ChannelPricing {
  /** Is the pack sold on this channel. */
  sold: boolean;
  original: number;
  /** Discount percent in effect (0 when none). */
  percent: number;
  discount: number;
  price: number;
}

export interface PackChannels {
  pos: ChannelPricing;
  online: ChannelPricing;
}

/**
 * Price of a pack on each channel (mirrors blink-server `pack-pricing`): the till uses till prices and
 * `posDiscountPercent ?? the online discount in effect`; Blink uses online prices and the pack discount.
 */
export function packChannels(
  pack: Pick<
    Pack,
    "items" | "discountEnabled" | "discountPercent" | "sellOnline" | "sellPos" | "posDiscountPercent"
  >,
  tillPrices: PriceMap,
  onlinePrices: PriceMap
): PackChannels {
  const online = packPricing(pack.items, pack.discountEnabled, pack.discountPercent, onlinePrices);
  const posPercent = pack.posDiscountPercent ?? online.percent;
  const pos = packPricing(pack.items, posPercent > 0, posPercent, tillPrices);
  const of = (p: PackPricing, sold: boolean): ChannelPricing => ({
    sold,
    original: p.original,
    percent: p.percent,
    discount: p.discount,
    price: p.packPrice,
  });
  return { pos: of(pos, pack.sellPos), online: of(online, pack.sellOnline) };
}

/** Free units a buy-X-get-Y line gives on top of its quantity. */
export function freeUnits(i: PackItem): number {
  if (!i.qtyPromoEnabled || !(i.buyQty > 0) || !(i.getQty > 0)) return 0;
  return Math.floor(i.quantity / i.buyQty) * i.getQty;
}

// ─── Review rules shown to the merchant (mirror hooks/merchant-catalog-review) ─
/** Staff turned the pack off: inactive with the reason kept as the review note. */
export function isPackRejected(p: Pick<Pack, "status" | "reviewNote">): boolean {
  return p.status === "inactive" && !!p.reviewNote?.trim();
}

export type PackReviewBanner = "rejected" | "in_review" | "free_delivery_ok" | null;

export function packReviewBanner(
  p: Pick<Pack, "status" | "reviewNote" | "freeDelivery" | "reviewedAt">
): PackReviewBanner {
  if (isPackRejected(p)) return "rejected";
  if (p.status === "under_review") return "in_review";
  if (p.status === "active" && p.freeDelivery && !!p.reviewedAt) return "free_delivery_ok";
  return null;
}

/** Was the pack just sent to Blink? Keys off the status the server returned. */
export function packSentForReview(before: PackStatus | undefined, after: PackStatus): boolean {
  return after === "under_review" && before !== "under_review";
}

/** Quick filters of the packs page. */
export type PacksChannelFilter = "all" | "pos" | "online" | "review";

export function matchesChannelFilter(
  p: Pick<Pack, "status" | "sellOnline" | "sellPos">,
  f: PacksChannelFilter
): boolean {
  if (f === "review") return p.status === "under_review";
  if (f === "pos") return p.sellPos;
  if (f === "online") return p.sellOnline;
  return true;
}

export type PacksListTab = "active" | "review" | "history";

export function packListTab(status: PackStatus): PacksListTab {
  return status === "active" ? "active" : status === "under_review" ? "review" : "history";
}

export type PacksHistoryFilter = "all" | "inactive" | "archived";

/** Packs shown under a tab (+ the history sub-filter). */
export function filterPacks(
  packs: readonly Pack[],
  tab: PacksListTab,
  history: PacksHistoryFilter = "all"
): Pack[] {
  return packs.filter((p) => {
    if (tab === "active") return p.status === "active";
    if (tab === "review") return p.status === "under_review";
    if (p.status !== "inactive" && p.status !== "archived") return false;
    return history === "all" || p.status === history;
  });
}

/** Draft is submittable: a name and at least one item. */
export const isDraftValid = (d: PackDraft): boolean =>
  d.name.trim().length > 0 && d.items.length > 0 && (d.sellOnline || d.sellPos);
