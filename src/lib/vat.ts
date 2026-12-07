import { roundMoney } from "@/lib/money";

export type VatMode = "none" | "included";

/** Default rate when VAT is on and none was set. */
export const DEFAULT_VAT_RATE = 19;

export interface VatBreakdown {
  /** Total excluding VAT (HT). */
  net: number;
  /** The VAT part (TVA). */
  vat: number;
  /** Total including VAT (TTC): what the customer pays, unchanged. */
  total: number;
}

/**
 * How much of a VAT-inclusive total is VAT. `net` is rounded to 2 decimals and `vat` is what is left, so
 * `net + vat === total` exactly. Returns `null` when there is no VAT to show (rate 0 or not a valid rate).
 */
export function vatBreakdown(totalInclVat: number, ratePercent: number): VatBreakdown | null {
  if (!Number.isFinite(totalInclVat) || !Number.isFinite(ratePercent) || ratePercent <= 0) return null;
  const total = roundMoney(totalInclVat);
  const net = roundMoney(total / (1 + ratePercent / 100));
  return { net, vat: roundMoney(total - net), total };
}

/** The VAT settings a document carries (from the shop's saved settings), or `null` when VAT is off. */
export function vatFor(
  totalInclVat: number,
  shop: { vatMode?: string | null; vatRate?: number | null } | null | undefined,
): (VatBreakdown & { rate: number }) | null {
  if (shop?.vatMode !== "included") return null;
  const rate = shop.vatRate ?? DEFAULT_VAT_RATE;
  const b = vatBreakdown(totalInclVat, rate);
  return b ? { ...b, rate } : null;
}

/** Reads the `vat_mode` / `vat_rate` keys of `pos_settings` (values may be strings in the offline copy). */
export function parseVatSettings(s: Record<string, unknown> | null | undefined): { vatMode: VatMode; vatRate: number | null } {
  if (s?.vat_mode !== "included") return { vatMode: "none", vatRate: null };
  const n = Number(s.vat_rate);
  const rate = s.vat_rate === undefined || s.vat_rate === null || s.vat_rate === "" || !Number.isFinite(n) ? DEFAULT_VAT_RATE : n;
  return { vatMode: "included", vatRate: rate };
}
