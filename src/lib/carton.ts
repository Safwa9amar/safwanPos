import { lineTotal } from "@/lib/cart-math";
import { roundMoney } from "@/lib/money";
import type { CartItem } from "@/types";

/**
 * The carton (pack) of a product: `qty` units sold together at `price`, with its own barcode(s). On the till a carton is its own
 * cart line (same product as the loose-unit line, never merged with it) at the unit price inside the carton, sent as a typed price.
 */
export interface CartonDef {
  /** Units in one carton. */
  qty: number;
  /** Price of the whole carton. */
  price: number;
}

type Cartoned = { packQty?: number | null; packPrice?: number | null };

/** The product's carton, or null when it has none (both numbers must be set and positive). */
export function cartonOf(p: Cartoned): CartonDef | null {
  const qty = Number(p.packQty);
  const price = Number(p.packPrice);
  return qty > 0 && price > 0 && Number.isFinite(qty) && Number.isFinite(price) ? { qty, price } : null;
}

/** Unit price inside the carton: carton price / units, to the cent. */
export const cartonUnitPrice = (packPrice: number, packQty: number): number => roundMoney(packPrice / packQty);

/**
 * What the till really charges for one carton at the rounded unit price (`lineTotal(unit, qty)`): it differs from the carton price
 * when the carton price does not divide evenly (e.g. 100 for 3 pieces: 33.33 x 3 = 99.99).
 */
export function cartonCharge(packPrice: number, packQty: number): { unit: number; total: number; exact: boolean } {
  const unit = cartonUnitPrice(packPrice, packQty);
  const total = lineTotal(unit, packQty);
  return { unit, total, exact: Math.abs(total - roundMoney(packPrice)) < 0.005 };
}

/** The key that tells two lines of one product apart: the loose-unit line keeps the product id, its carton line gets a suffix. */
export const lineKey = (item: Pick<CartItem, "productId" | "carton">): string => (item.carton ? `${item.productId}#carton` : item.productId);

/** How many whole cartons a carton line holds (0 for any other line). */
export const cartonCount = (item: Pick<CartItem, "quantity" | "carton">): number => (item.carton ? Math.round((item.quantity / item.carton.qty) * 1000) / 1000 : 0);

/** Quantity (in units) of `cartons` cartons of this line. */
export const cartonUnits = (carton: { qty: number }, cartons: number): number => Math.round(carton.qty * cartons * 1000) / 1000;

type Sellable = { id: string; name: string; price: number; stock: number; unit: string } & Cartoned;

/** The unit line a product makes when it is not a carton (the caller may add a level price on top). */
export function cartonLine(product: Sellable, cartons = 1): CartItem | null {
  const def = cartonOf(product);
  if (!def) return null;
  const unit = cartonUnitPrice(def.price, def.qty);
  return {
    productId: product.id,
    name: product.name,
    price: unit,
    listPrice: product.price,
    manual: "override",
    quantity: cartonUnits(def, cartons),
    stock: product.stock,
    unit: product.unit as CartItem["unit"],
    carton: { qty: def.qty, price: unit },
  };
}

export interface CartonInput {
  qty: number | null;
  price: number | null;
  codes: string[];
  /** The product's own unit codes. */
  unitCodes: string[];
}
export type CartonError = "pair" | "qty" | "price" | "code_is_unit" | null;

/** Form rules: qty and price together; qty > 0 (a carton of one piece is pointless but allowed); price > 0; no carton code equal to a unit code of the product. */
export function validateCarton(i: CartonInput): CartonError {
  const hasQty = i.qty != null && !Number.isNaN(i.qty);
  const hasPrice = i.price != null && !Number.isNaN(i.price);
  const hasCodes = i.codes.some((c) => c.trim() !== "");
  if (!hasQty && !hasPrice && !hasCodes) return null;
  if (hasQty !== hasPrice) return "pair";
  if (hasCodes && !hasQty) return "pair";
  if (hasQty && !((i.qty as number) > 0)) return "qty";
  if (hasPrice && !((i.price as number) > 0)) return "price";
  const units = new Set(i.unitCodes.map((c) => c.trim()).filter(Boolean));
  return i.codes.some((c) => units.has(c.trim())) ? "code_is_unit" : null;
}
