/**
 * Purchase-order finder types: wire rows of blink-server
 * `/pos/suppliers/{purchase-lookup,purchase-products,:id/usual-products}` and
 * the camelCase view models the new-purchase-order screen uses.
 */

// ─── Wire ───────────────────────────────────────────────────────────
export interface ApiPurchaseProduct {
  id: string;
  title: string;
  image_url: string | null;
  barcode: string | null;
  stock: number;
  min_stock: number | null;
  sale_unit: string;
  cost_price: number | null;
  pos_price: number | null;
  /** Newest cost on this supplier's orders; null without a supplier or history. */
  last_cost_from_supplier: number | null;
  last_bought_at: string | null;
}
export interface ApiLibraryHit {
  id: string;
  name: string | null;
  name_ar: string | null;
  name_fr: string | null;
  barcode: string | null;
  brand: string | null;
  category: string | null;
  unit: string | null;
  image_url: string | null;
}
export type ApiPurchaseLookup =
  | { kind: "product"; product: ApiPurchaseProduct }
  | { kind: "library"; library: ApiLibraryHit }
  | { kind: "none"; code: string };
export interface ApiPurchaseSearch {
  products: ApiPurchaseProduct[];
  library: ApiLibraryHit[];
}
export interface ApiUsualProduct extends ApiPurchaseProduct {
  times: number;
  last_qty: number;
}

// ─── View models ────────────────────────────────────────────────────
export type PurchaseSource = "all" | "mine" | "library" | "low";

export interface PurchaseProduct {
  id: string;
  name: string;
  image: string | null;
  barcode: string | null;
  stock: number;
  minStock: number | null;
  unit: string;
  costPrice: number | null;
  posPrice: number | null;
  lastCost: number | null;
  lastBoughtAt: Date | null;
}
export interface UsualProduct extends PurchaseProduct {
  times: number;
  lastQty: number;
}
export interface LibraryHit {
  id: string;
  name: string;
  nameAr: string | null;
  nameFr: string | null;
  barcode: string | null;
  brand: string | null;
  category: string | null;
  unit: string | null;
  image: string | null;
}
export type PurchaseLookup =
  | { kind: "product"; product: PurchaseProduct }
  | { kind: "library"; library: LibraryHit }
  | { kind: "none"; code: string };

export const toPurchaseProduct = (r: ApiPurchaseProduct): PurchaseProduct => ({
  id: r.id,
  name: r.title,
  image: r.image_url || null,
  barcode: r.barcode || null,
  stock: Number(r.stock ?? 0),
  minStock: r.min_stock == null ? null : Number(r.min_stock),
  unit: r.sale_unit,
  costPrice: r.cost_price == null ? null : Number(r.cost_price),
  posPrice: r.pos_price == null ? null : Number(r.pos_price),
  lastCost: r.last_cost_from_supplier == null ? null : Number(r.last_cost_from_supplier),
  lastBoughtAt: r.last_bought_at ? new Date(r.last_bought_at) : null,
});
export const toUsualProduct = (r: ApiUsualProduct): UsualProduct => ({
  ...toPurchaseProduct(r),
  times: Number(r.times),
  lastQty: Number(r.last_qty),
});
export const toLibraryHit = (r: ApiLibraryHit): LibraryHit => ({
  id: r.id,
  name: r.name || r.name_fr || r.name_ar || r.barcode || r.id,
  nameAr: r.name_ar,
  nameFr: r.name_fr,
  barcode: r.barcode,
  brand: r.brand,
  category: r.category,
  unit: r.unit,
  image: r.image_url || null,
});
export function toPurchaseLookup(r: ApiPurchaseLookup): PurchaseLookup {
  if (r.kind === "product") return { kind: "product", product: toPurchaseProduct(r.product) };
  if (r.kind === "library") return { kind: "library", library: toLibraryHit(r.library) };
  return { kind: "none", code: r.code };
}

export type PaymentMode = "full" | "partial" | "credit";
export interface PurchasePayment {
  mode: PaymentMode;
  amount?: number;
}
