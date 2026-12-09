import { describe, expect, it } from "vitest";

import { parseQuickSell, quickSellQuantity, quickSellTarget } from "../quick-sell";

const q = (text: string) => parseQuickSell(text);

describe("parseQuickSell", () => {
  it.each([
    ["3 * cannete", 3, "cannete"],
    ["3*cannete", 3, "cannete"],
    ["3 x cannete", 3, "cannete"],
    ["3x cannete", 3, "cannete"],
    ["3 X cannete", 3, "cannete"],
    ["3× cannete", 3, "cannete"],
    ["3 × cannete", 3, "cannete"],
    ["10*eggs", 10, "eggs"],
    ["cannete * 3", 3, "cannete"],
    ["cannete*3", 3, "cannete"],
    ["cannete x3", 3, "cannete"],
    ["cannete x 3", 3, "cannete"],
    ["cannete ×3", 3, "cannete"],
    ["0,5 * تفاح", 0.5, "تفاح"],
    ["1.5*pommes", 1.5, "pommes"],
    ["٣ * بيض", 3, "بيض"],
    ["١٠*بيض", 10, "بيض"],
    ["٠٫٥ * تفاح", 0.5, "تفاح"],
    ["  3   *   coca  cola  ", 3, "coca cola"],
    ["2 * lait 1.5l", 2, "lait 1.5l"],
    ["xbox x3", 3, "xbox"],
    ["xbox * 3", 3, "xbox"],
    ["3 x xbox", 3, "xbox"],
    ["1.23456 * pain", 1.235, "pain"],
  ])("%s", (text, quantity, term) => {
    expect(q(text)).toEqual({ quantity, term });
  });

  it.each([
    "",
    "   ",
    "3",
    "0.5",
    "6111245000123",
    "3*5",
    "3 x 5",
    "3*6111245000123",
    "xbox 3",
    "3 xbox",
    "3xbox",
    "max 3",
    "cannete",
    "3 * a",
    "3 *",
    "* cannete",
    "0 * cannete",
    "0,0001 * cannete",
    "1000000 * cannete",
    "cannete x0",
  ])("is not a quick sell: %j", (text) => {
    expect(q(text)).toBeNull();
  });
});

describe("quickSellQuantity", () => {
  it("rounds whole-unit products to a whole unit of at least 1", () => {
    expect(quickSellQuantity(2.5, "EACH")).toBe(3);
    expect(quickSellQuantity(0.4, "EACH")).toBe(1);
    expect(quickSellQuantity(1.4, "BOX")).toBe(1);
  });
  it("keeps the decimals of weighed products", () => {
    expect(quickSellQuantity(0.5, "KG")).toBe(0.5);
    expect(quickSellQuantity(1.2345, "L")).toBe(1.235);
  });
  it("falls back to 1 for a bad quantity", () => {
    expect(quickSellQuantity(Number.NaN, "EACH")).toBe(1);
    expect(quickSellQuantity(-2, "KG")).toBe(1);
  });
});

describe("quickSellTarget", () => {
  const empty = { items: [] };
  const filled = { items: [{}] };
  it("uses the active cart when it is empty", () => {
    expect(quickSellTarget([empty], 0)).toBe("active");
    expect(quickSellTarget([filled, empty], 1)).toBe("active");
  });
  it("opens a new cart when the active one has lines", () => {
    expect(quickSellTarget([filled], 0)).toBe("new");
    expect(quickSellTarget([empty, filled], 1)).toBe("new");
  });
  it("is full when every cart is taken", () => {
    expect(quickSellTarget(Array(9).fill(filled), 0)).toBe("full");
    expect(quickSellTarget(Array(3).fill(filled), 0, 3)).toBe("full");
  });
});
