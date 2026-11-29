/**
 * Catalog view models + the wire shapes of blink-server `/pos/catalog`.
 * The catalog is the Blink store's own products: `price` here is the TILL
 * price (pos_price, else the online price); `onlinePrice` is what Blink
 * customers pay.
 */

export const PRODUCT_UNITS = ["EACH", "KG", "G", "L", "ML", "M", "BOX", "PACK"] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];

/** Units sold by weight/volume/length (fractional quantities, weight dialog). */
export const isWeightedUnit = (unit: string) => unit !== "EACH" && unit !== "BOX" && unit !== "PACK";

export type ReviewStatus = "approved" | "pending" | "rejected";

// ─── Wire (snake_case) ───────────────────────────────────────────────
export interface ApiProduct {
  id: string;
  title: string;
  description: string | null;
  image: string;
  photos: string[];
  brand: string;
  category: string;
  barcodes: string[];
  price: number;
  pos_price: number | null;
  online_price: number;
  cost_price: number | null;
  stock: number;
  min_stock: number;
  sale_unit: string;
  production_date: string | null;
  expiry_date: string | null;
  is_available: boolean;
  review_status: ReviewStatus;
  review_note: string | null;
  suggested_price: number | null;
  /** Blink's reference price (centre of the ±20 % auto-accept band). */
  blink_price?: number | null;
  suggestion_status: "pending" | "accepted" | "declined" | null;
  library_product_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiCategory {
  id: string;
  name: string;
  product_count: number;
}

export interface ApiLibraryProduct {
  id: string;
  name_en: string | null;
  name_fr: string | null;
  name_ar: string | null;
  description_en: string | null;
  description_fr: string | null;
  description_ar: string | null;
  barcode: string | null;
  brand: string | null;
  category: string | null;
  unit: string | null;
  photos: string[];
  in_store: boolean;
}

// ─── View models (what the components already use) ───────────────────
export interface Category {
  /** The category name (unique per store). */
  id: string;
  name: string;
  productCount: number;
}

export interface Barcode {
  id: string;
  code: string;
  productId: string;
}

export interface Product {
  id: string;
  name: string;
  /** Till price. */
  price: number;
  stock: number;
  minStock: number;
  unit: ProductUnit;
  image: string | null;
  productionDate: Date | null;
  expiryDate: Date | null;
  createdAt: Date;
  /** Pass back as `expected_updated_at` when editing. */
  updatedAt: Date;
  categoryId: string | null;
  /** Blink store id (kept for the old `userId` field). */
  userId: string;
  // ── Blink online state ──
  /** What Blink customers pay. */
  onlinePrice: number;
  posPrice: number | null;
  /** Hidden (null) from cashiers. */
  costPrice: number | null;
  reviewStatus: ReviewStatus;
  reviewNote: string | null;
  suggestedPrice: number | null;
  /** Blink's reference price; null when unset. */
  blinkPrice?: number | null;
  suggestionStatus: "pending" | "accepted" | "declined" | null;
  isAvailable: boolean;
  libraryProductId: string | null;
}

export interface ProductWithCategory extends Product {
  category: Category | null;
}

export interface PriceHistoryEntry {
  price: number;
  purchaseDate: Date;
}

export interface ProductWithCategoryAndBarcodes extends ProductWithCategory {
  barcodes: Barcode[];
  /** Latest buying price only (cost_price), newest first. */
  priceHistory: PriceHistoryEntry[];
}

export function toProduct(p: ApiProduct, storeId = ""): ProductWithCategoryAndBarcodes {
  const unit = p.sale_unit.toUpperCase() as ProductUnit;
  return {
    id: p.id,
    name: p.title,
    price: p.price,
    stock: p.stock,
    minStock: p.min_stock,
    unit: (PRODUCT_UNITS as readonly string[]).includes(unit) ? unit : "EACH",
    image: p.image || null,
    productionDate: p.production_date ? new Date(p.production_date) : null,
    expiryDate: p.expiry_date ? new Date(p.expiry_date) : null,
    createdAt: new Date(p.created_at),
    updatedAt: new Date(p.updated_at),
    categoryId: p.category || null,
    userId: storeId,
    onlinePrice: p.online_price,
    posPrice: p.pos_price,
    costPrice: p.cost_price,
    reviewStatus: p.review_status,
    reviewNote: p.review_note,
    suggestedPrice: p.suggested_price,
    blinkPrice: p.blink_price ?? null,
    suggestionStatus: p.suggestion_status,
    isAvailable: p.is_available,
    libraryProductId: p.library_product_id,
    category: p.category ? { id: p.category, name: p.category, productCount: 0 } : null,
    barcodes: p.barcodes.map((code) => ({ id: code, code, productId: p.id })),
    priceHistory: p.cost_price != null ? [{ price: p.cost_price, purchaseDate: new Date(p.updated_at) }] : [],
  };
}

export function toCategory(c: ApiCategory): Category {
  return { id: c.id, name: c.name, productCount: c.product_count };
}
