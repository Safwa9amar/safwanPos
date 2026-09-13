/**
 * Where a product sits against its own reorder threshold.
 *
 * The rule lives here rather than being re-derived in each view, so the POS
 * tile, the inventory table and the inventory summary can never disagree about
 * what "low" means.
 */
export type StockLevel = "out" | "low" | "ok";

/** The fields the rule needs. Anything product-shaped satisfies it. */
type StockFields = { stock: number; minStock: number };

/**
 * `minStock` of 0 means the shop has not set an alert level, so nothing is ever
 * "low" — only genuinely out of stock. A product at exactly `minStock` counts
 * as low: that is the point at which it should be reordered.
 */
export function getStockLevel({ stock, minStock }: StockFields): StockLevel {
  if (stock <= 0) return "out";
  if (minStock > 0 && stock <= minStock) return "low";
  return "ok";
}

export function isLowStock(product: StockFields): boolean {
  return getStockLevel(product) === "low";
}

export function countLowStock(products: StockFields[]): number {
  return products.reduce((total, product) => (isLowStock(product) ? total + 1 : total), 0);
}
