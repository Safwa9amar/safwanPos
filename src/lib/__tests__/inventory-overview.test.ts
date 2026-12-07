import { describe, expect, it } from "vitest";
import { hasNoCost, matchesFilter, overviewCounts, stockBarPercent, stockValue, type OverviewProduct } from "@/lib/inventory-overview";

const NOW = new Date("2026-06-01T12:00:00Z");
const day = (n: number) => new Date(NOW.getTime() + n * 86400000);
const p = (o: Partial<OverviewProduct> = {}): OverviewProduct => ({
  stock: 10, minStock: 0, avgCost: 5, lastCost: 5, unknownCostQty: 0, expiryDate: null, reviewStatus: "approved", ...o,
});

describe("inventory overview", () => {
  it("counts every tile and chip", () => {
    const list = [
      p(), // fine
      p({ stock: 3, minStock: 5 }), // low
      p({ stock: 0 }), // out
      p({ stock: -4 }), // negative = out
      p({ avgCost: null, lastCost: null }), // no cost
      p({ unknownCostQty: 2 }), // some units without cost
      p({ expiryDate: day(10) }), // expiring
      p({ expiryDate: day(-3) }), // expired counts as expiring
      p({ expiryDate: day(90) }), // far
      p({ reviewStatus: "pending" }), // off blink
    ];
    const c = overviewCounts(list, NOW);
    expect(c).toMatchObject({ all: 10, low: 1, out: 2, no_cost: 2, expiring: 2, off_blink: 1 });
  });

  it("uses the shared stock rule: no minimum means never low", () => {
    expect(matchesFilter(p({ stock: 1, minStock: 0 }), "low")).toBe(false);
    expect(matchesFilter(p({ stock: 5, minStock: 5 }), "low")).toBe(true);
  });

  it("stock value = stock x cost for known cost and stock above zero", () => {
    const list = [
      p({ stock: 10, avgCost: 4, lastCost: 9 }), // 40 (average wins)
      p({ stock: 3, avgCost: null, lastCost: 7 }), // 21 (last cost)
      p({ stock: 5, avgCost: null, lastCost: null }), // unknown cost: skipped
      p({ stock: -2, avgCost: 10 }), // negative: skipped
      p({ stock: 0, avgCost: 10 }), // empty: skipped
    ];
    expect(stockValue(list)).toBe(61);
    expect(hasNoCost(list[2])).toBe(true);
  });

  it("level bar", () => {
    expect(stockBarPercent(3, 10)).toBe(30);
    expect(stockBarPercent(30, 10)).toBe(100);
    expect(stockBarPercent(10, 0)).toBe(50);
    expect(stockBarPercent(-5, 0)).toBe(100);
    expect(stockBarPercent(0, 5)).toBe(3);
  });
});
