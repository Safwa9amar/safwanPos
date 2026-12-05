import { roundMoney } from "@/lib/money";
import type { InvoiceScan, ScanHeader } from "@/lib/blink/types/invoice-scan";

export type CostBasis = "ht" | "ttc";

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** Positive finite number or the fallback. */
export function positive(n: unknown, fallback = 0): number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Pack size to use: at least 1. */
export function safePack(pack: unknown): number {
  return positive(pack, 1);
}

/** Units received = invoice quantity x pack size ("15 packs x 6 = 90"). */
export function unitQuantity(quantity: number, pack: number): number {
  return round3(Math.max(0, quantity) * safePack(pack));
}

/** Price of one sale unit from the price of one pack ("210 / 6 = 35"). */
export function unitCost(packPrice: number, pack: number): number {
  return packPrice / safePack(pack);
}

/** TVA rate as a percentage; the server sends 19, tolerate 0.19. */
export function tvaRatePercent(header: Pick<ScanHeader, "tva_rate" | "total_ht" | "total_tva">): number {
  let r = header.tva_rate;
  if (r == null && header.total_ht && header.total_tva != null && header.total_ht > 0) {
    r = (header.total_tva / header.total_ht) * 100;
  }
  if (r == null || !Number.isFinite(r) || r <= 0) return 0;
  return r < 1 ? r * 100 : r;
}

/** Converts a price between HT and TTC at the given TVA percentage. */
export function convertBasis(value: number, from: CostBasis, to: CostBasis, ratePercent: number): number {
  if (from === to || ratePercent <= 0) return value;
  const f = 1 + ratePercent / 100;
  return from === "ht" ? value * f : value / f;
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.001);

/**
 * Which basis the invoice's printed unit prices are in. Facture lines are HT;
 * only when the lines add up to the TTC total (and not the HT one) is it TTC.
 */
export function printedBasis(scan: Pick<InvoiceScan, "header" | "checks">): CostBasis {
  const { total_ht, total_ttc } = scan.header;
  const sum = scan.checks.lines_total;
  if (total_ttc != null && close(sum, total_ttc) && !(total_ht != null && close(sum, total_ht))) {
    return "ttc";
  }
  return "ht";
}

/** Cost per sale unit in the chosen basis, rounded to the cent. */
export function costPerUnit(
  packPrice: number,
  pack: number,
  printed: CostBasis,
  chosen: CostBasis,
  ratePercent: number
): number {
  return roundMoney(convertBasis(unitCost(packPrice, pack), printed, chosen, ratePercent));
}

/** Line total in the chosen basis (units x cost per unit). */
export function lineTotal(quantity: number, pack: number, cost: number): number {
  return roundMoney(unitQuantity(quantity, pack) * cost);
}

/** Direction of a cost change vs the previous cost. */
export function costTrend(next: number, previous: number | null | undefined): "up" | "down" | "same" | null {
  if (previous == null || previous <= 0) return null;
  const d = roundMoney(next - previous);
  return d > 0 ? "up" : d < 0 ? "down" : "same";
}
