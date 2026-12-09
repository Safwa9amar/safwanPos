import { toProduct, type ApiProduct, type Category, type ProductWithCategoryAndBarcodes } from "@/lib/blink/types/catalog";
import { toCustomer, type Customer } from "@/lib/blink/types/customers";
import type { LocalCustomer, LocalProduct } from "@/lib/offline/types";

/** Fields the till copy does not keep; the till screens never read them. */
const NOT_KEPT = {
  description: null,
  photos: [],
  brand: "",
  pos_price: null,
  cost_price: null,
  production_date: null,
  expiry_date: null,
  is_available: true,
  review_status: "approved",
  review_note: null,
  suggested_price: null,
  suggestion_status: null,
  library_product_id: null,
} as const;

/** Local product -> the view model `ProductGrid`, the cart and the barcode index already use. */
export function localToProduct(p: LocalProduct, storeId: string): ProductWithCategoryAndBarcodes {
  // The till shows none of the inventory fields (and never a cost): they are forced back to the plain defaults.
  const api: ApiProduct = { ...p, ...NOT_KEPT, photos: [], online_price: p.price, created_at: p.updated_at };
  return toProduct(api, storeId);
}

/** The category picker's list: the category names present in the products. */
export function categoriesOf(products: LocalProduct[]): Category[] {
  const counts = new Map<string, number>();
  for (const p of products) if (p.category) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, productCount]) => ({ id: name, name, productCount }));
}

export function localToCustomer(c: LocalCustomer): Customer {
  return toCustomer({
    ...c,
    email: c.email ?? null,
    address: c.address ?? null,
    nif: c.nif ?? null,
    nis: c.nis ?? null,
    rc: c.rc ?? null,
    ai: c.ai ?? null,
    last_reminded_at: c.last_reminded_at ?? null,
    blink_user_id: c.blink_user_id ?? null,
    created_at: c.created_at ?? c.updated_at,
  });
}
