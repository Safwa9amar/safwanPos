import type { CostBasis } from "./math";

export const COST_BASIS_KEY = "blink-pos:invoice-scan-cost-basis";

/** The last HT/TTC choice on this device; TTC when none (small shops can't reclaim TVA). */
export function readCostBasis(): CostBasis {
  try {
    const v = window.localStorage.getItem(COST_BASIS_KEY);
    return v === "ht" || v === "ttc" ? v : "ttc";
  } catch {
    return "ttc";
  }
}

export function writeCostBasis(basis: CostBasis): void {
  try {
    window.localStorage.setItem(COST_BASIS_KEY, basis);
  } catch {
    // Private mode / blocked storage: the choice just isn't remembered.
  }
}
