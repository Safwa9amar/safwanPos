import { describe, expect, it } from "vitest";
import { profitOf, quickPrice, stepStock, stepsDone } from "../product-add";

describe("quickPrice", () => {
  it("adds the markup and rounds to the nearest 5", () => {
    expect(quickPrice(100, 20)).toBe(120);
    expect(quickPrice(130, 10)).toBe(145);
    expect(quickPrice(77, 30)).toBe(100);
  });
  it("is null without a cost", () => {
    expect(quickPrice(null, 20)).toBeNull();
    expect(quickPrice(undefined, 20)).toBeNull();
    expect(quickPrice(0, 20)).toBeNull();
    expect(quickPrice(Number.NaN, 20)).toBeNull();
  });
  it("never returns 0 for a tiny cost", () => {
    expect(quickPrice(1, 10)).toBe(1.1);
  });
});

describe("profitOf", () => {
  it("is unknown when the cost or the price is missing", () => {
    expect(profitOf(null, 100).state).toBe("unknown");
    expect(profitOf(50, 0).state).toBe("unknown");
    expect(profitOf(0, 50).state).toBe("unknown");
  });
  it("reports profit and percent", () => {
    expect(profitOf(100, 125)).toEqual({ state: "profit", amount: 25, pct: 25 });
    expect(profitOf(100, 100)).toEqual({ state: "profit", amount: 0, pct: 0 });
  });
  it("reports a loss under the buy price", () => {
    expect(profitOf(100, 80)).toEqual({ state: "loss", amount: -20, pct: -20 });
  });
});

describe("stepsDone", () => {
  it("ticks each step on its own condition", () => {
    expect(stepsDone({ name: " ", price: 0, stock: 0 })).toEqual([false, false, false]);
    expect(stepsDone({ name: "Milk", price: 120, stock: 0 })).toEqual([true, true, false]);
    expect(stepsDone({ name: "", price: Number.NaN, stock: 3 })).toEqual([false, false, true]);
  });
});

describe("stepStock", () => {
  it("steps and never goes below 0", () => {
    expect(stepStock(5, 1, 1)).toBe(6);
    expect(stepStock(0, -1, 1)).toBe(0);
    expect(stepStock(undefined, 1, 1)).toBe(1);
  });
  it("has no float noise on weighted steps", () => {
    expect(stepStock(0.1, 1, 0.001)).toBe(0.101);
    expect(stepStock(0.3, 1, 0.1)).toBe(0.4);
  });
});
