import { describe, expect, it } from "vitest";

import { basketTextWithout, parseQuickBasket, parseQuickSell, preferPlainSearch, quickSellQuantity, quickSellTarget } from "../quick-sell";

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

const b = (text: string) => parseQuickBasket(text)?.items.map((i) => [i.quantity, i.term]) ?? null;

describe("parseQuickBasket", () => {
  it.each([
    ["3 * coca + 10 chips + 0.5 * lentile", [[3, "coca"], [10, "chips"], [0.5, "lentile"]]],
    ["3 coca 0.5 lentil", [[3, "coca"], [0.5, "lentil"]]],
    ["3 * coca 10 chips", [[3, "coca"], [10, "chips"]]],
    ["10 chips", [[10, "chips"]]],
    ["3x coca + 2x chips", [[3, "coca"], [2, "chips"]]],
    ["coca x3 + chips * 2", [[3, "coca"], [2, "chips"]]],
    ["3*coca+10*chips", [[3, "coca"], [10, "chips"]]],
    ["3 × coca", [[3, "coca"]]],
    ["0,5 kg tomate", [[0.5, "kg tomate"]]],
    ["٣ * كوكا + ١٠ شيبس", [[3, "كوكا"], [10, "شيبس"]]],
    ["٣ كوكا ٠٫٥ عدس", [[3, "كوكا"], [0.5, "عدس"]]],
    ["3 coca 33cl 2 chips", [[3, "coca 33cl"], [2, "chips"]]],
    ["3 coca 33cl", [[3, "coca 33cl"]]],
    ["2 lait 1.5l 4 oeufs", [[2, "lait 1.5l"], [4, "oeufs"]]],
    ["5 7up 2 fanta", [[5, "7up"], [2, "fanta"]]],
    ["3 jus 1 litre", [[3, "jus"], [1, "litre"]]],
    ["3 coca 1", [[3, "coca 1"]]],
    ["3 coca +", [[3, "coca"]]],
    ["3 coca + chips", [[3, "coca"], [1, "chips"]]],
    ["3 coca + c", [[3, "coca"]]],
    ["3 x xbox", [[3, "xbox"]]],
    ["3 xbox", [[3, "xbox"]]],
    ["  3   coca   cola  ", [[3, "coca cola"]]],
  ])("%s", (text, items) => {
    expect(b(text)).toEqual(items);
  });

  it.each([
    "",
    "   ",
    "3",
    "+",
    "3 *",
    "cannete",
    "coca 33cl 2 chips",
    "coca + chips",
    "xbox 3",
    "6111245000123",
    "3 6111245000123",
    "0555 12 34 56",
    "3 x 5",
    "0 * coca",
    "1000000 coca",
    "3 a",
    "c + 3 coca + d d d x0",
  ])("is not a basket: %j", (text) => {
    expect(b(text)).toBeNull();
  });

  it("keeps every single form parseQuickSell knows", () => {
    for (const t of ["3 * cannete", "cannete x3", "0,5 * تفاح", "xbox x3", "1.23456 * pain", "2 * lait 1.5l"]) {
      const one = parseQuickSell(t);
      expect(parseQuickBasket(t)?.items.map(({ quantity, term }) => ({ quantity, term }))).toEqual([one]);
    }
  });

  it("limits to 30 items", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => `1 item${i}`).join(" + ");
    expect(parseQuickBasket(many(30))?.items).toHaveLength(30);
    expect(parseQuickBasket(many(31))).toBeNull();
  });

  it("the current item is the last, a too short last item goes to the tail", () => {
    const k = parseQuickBasket("3 coca + 10 chips")!;
    expect(k.current.term).toBe("chips");
    expect(k.tail).toBe("");
    const t = parseQuickBasket("3 coca + 10 c")!;
    expect(t.current.term).toBe("coca");
    expect(t.tail).toBe("10 c");
  });

  it("flags the bare form", () => {
    expect(parseQuickBasket("3 coca 2 chips")?.bare).toBe(true);
    expect(parseQuickBasket("3 * coca")?.bare).toBe(false);
    expect(parseQuickBasket("3x coca")?.bare).toBe(false);
    expect(parseQuickBasket("3 coca + 2 chips")?.bare).toBe(false);
  });

  it("takes an item out of the text", () => {
    const k = parseQuickBasket("3 * coca + 10 chips + 2 c")!;
    expect(basketTextWithout(k, 0)).toBe("10 chips + 2 c");
    expect(basketTextWithout(k, 1)).toBe("3 * coca + 2 c");
    expect(basketTextWithout(parseQuickBasket("3 coca")!, 0)).toBe("");
  });
});

describe("preferPlainSearch", () => {
  const products = [
    { name: "7 Up 33cl", barcodes: [] as string[] },
    { name: "Coca-Cola 1L", barcodes: [] as string[] },
    { name: "4 Fromages", barcodes: [] as string[], also: ["pizza"] },
  ];
  const d = (p: (typeof products)[number]) => p;
  it("prefers the plain search when a product name starts with that number", () => {
    expect(preferPlainSearch("7 up", products, d)).toBe(true);
    expect(preferPlainSearch("4 fromages", products, d)).toBe(true);
  });
  it("does not when no product has the number as a token", () => {
    expect(preferPlainSearch("3 coca", products, d)).toBe(false);
    expect(preferPlainSearch("7 coca", products, d)).toBe(false);
  });
  it("never for the explicit forms", () => {
    expect(preferPlainSearch("7 * up", products, d)).toBe(false);
    expect(preferPlainSearch("7x up", products, d)).toBe(false);
    expect(preferPlainSearch("7 up + 2 coca", products, d)).toBe(false);
  });
  it("false when it is not a quick sell at all", () => {
    expect(preferPlainSearch("up", products, d)).toBe(false);
  });
});
