// Shared POS view types. Domain types live next to their API mappers in
// `src/lib/blink/types/<domain>.ts`; this barrel only re-exports the catalog and
// sales shapes that many components import from `@/types`.

export type { Product, Category, Barcode, ProductWithCategory, ProductWithCategoryAndBarcodes, ProductUnit } from '@/lib/blink/types/catalog';
import type { ProductUnit } from '@/lib/blink/types/catalog';

export type CartItem = {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  stock: number;
  unit: ProductUnit;
  discount?: number;
  /** Set on pack lines (productId is `pack:<id>` then): the pack sold whole at its server price. */
  packId?: string;
  packItems?: { productId?: string; name: string; quantity: number; freeQty: number }[];
};

export type { SaleItem, Sale } from '@/lib/blink/types/sales';
