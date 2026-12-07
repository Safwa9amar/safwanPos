import { lineTotal } from "@/lib/cart-math";
import { roundMoney } from "@/lib/money";
import type { TillSettings } from "@/lib/till-settings";

/**
 * Barcodes printed by a shop scale, EAN-13: `PP IIIII VVVVV C` = prefix, 5-digit item code, 5-digit value, check digit
 * (not verified). The product holds a barcode equal to `IIIII` or to `PPIIIII`.
 * weight: VVVVV is grams -> `value` in kg. price: VVVVV is centimes -> `value` in currency units.
 */
export interface ScaleDecoded {
  /** The barcodes a product may carry for this item: `IIIII` and `PPIIIII`. */
  itemCodes: [string, string];
  /** kg for "weight", currency units for "price". */
  value: number;
  kind: "weight" | "price";
}

type ScaleSettings = Pick<TillSettings, "scaleEnabled" | "scalePrefixes" | "scaleValue">;

export function decodeScaleBarcode(code: string, settings: ScaleSettings): ScaleDecoded | null {
  if (!settings.scaleEnabled) return null;
  const c = code.trim();
  if (!/^\d{13}$/.test(c)) return null;
  const prefix = c.slice(0, 2);
  if (!settings.scalePrefixes.includes(prefix)) return null;
  const item = c.slice(2, 7);
  const raw = Number(c.slice(7, 12));
  return {
    itemCodes: [item, prefix + item],
    value: settings.scaleValue === "price" ? raw / 100 : raw / 1000,
    kind: settings.scaleValue,
  };
}

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

export interface ScaleMatch<P> {
  product: P;
  quantity: number;
  /** What the line comes to at the price in `price` (for "price" barcodes: the printed total). */
  lineTotal: number;
  /** The unit price to charge. */
  price: number;
  /** "override": the rounding of the quantity could not give the printed total at the product's price, so the unit price was adjusted. */
  manual?: "override";
}

/** Finds the product of a decoded scale barcode among `products` and works out the quantity and the line. null = no product has that item code (or its price is 0 for a "price" barcode). */
export function resolveScaleBarcode<P extends { price: number; barcodes?: { code: string }[] }>(decoded: ScaleDecoded, products: readonly P[]): ScaleMatch<P> | null {
  const product = products.find((p) => (p.barcodes ?? []).some((b) => b?.code === decoded.itemCodes[0] || b?.code === decoded.itemCodes[1]));
  if (!product) return null;
  if (decoded.kind === "weight") {
    const quantity = round3(decoded.value);
    if (!(quantity > 0)) return null;
    return { product, quantity, price: product.price, lineTotal: lineTotal(product.price, quantity) };
  }
  const total = roundMoney(decoded.value);
  if (!(product.price > 0) || !(total > 0)) return null;
  const quantity = round3(total / product.price);
  if (!(quantity > 0)) return null;
  const at = lineTotal(product.price, quantity);
  if (Math.abs(at - total) <= 0.01) return { product, quantity, price: product.price, lineTotal: at };
  const price = roundMoney(total / quantity);
  return { product, quantity, price, manual: "override", lineTotal: lineTotal(price, quantity) };
}
