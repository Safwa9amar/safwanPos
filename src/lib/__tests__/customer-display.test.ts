import { describe, expect, it } from "vitest";

import {
  PAID_SCREEN_MS,
  cartMessageOf,
  changedLineIndex,
  displayChannelName,
  displayStateOf,
  initialDisplayStore,
  paidMessageOf,
  parseDisplayMessage,
  reduceDisplay,
  type CartMessage,
} from "@/lib/customer-display";

const cart = (n: number, extra: Partial<CartMessage> = {}): CartMessage => ({
  type: "cart",
  storeName: "Shop",
  logo: null,
  lines: Array.from({ length: n }, (_, i) => ({ name: `P${i}`, quantity: 1, unit: "EACH", unitPrice: 100, lineTotal: 100 })),
  subtotal: n * 100,
  discount: 0,
  total: n * 100,
  ...extra,
});

describe("cartMessageOf", () => {
  it("prices lines like the sale does and totals them", () => {
    const m = cartMessageOf({ storeName: "S", logo: "l.png", items: [{ name: "Cheese", price: 249.99, quantity: 0.35, unit: "KG" }, { name: "Milk", price: 50, quantity: 2, unit: "EACH" }] });
    expect(m.lines[0].lineTotal).toBe(87.5);
    expect(m.lines[1].lineTotal).toBe(100);
    expect(m.subtotal).toBe(187.5);
    expect(m.total).toBe(187.5);
    expect(m.logo).toBe("l.png");
  });
  it("carries a higher listPrice only, and tolerates its absence", () => {
    const m = cartMessageOf({ storeName: "S", logo: null, items: [{ name: "A", price: 80, quantity: 1, unit: "EACH", listPrice: 100 }, { name: "B", price: 80, quantity: 1, unit: "EACH", listPrice: 80 }, { name: "C", price: 80, quantity: 1, unit: "EACH" }] });
    expect(m.lines[0].listPrice).toBe(100);
    expect(m.lines[1]).not.toHaveProperty("listPrice");
    expect(m.lines[2]).not.toHaveProperty("listPrice");
  });
  it("clamps the discount into the subtotal", () => {
    const items = [{ name: "A", price: 100, quantity: 1, unit: "EACH" }];
    expect(cartMessageOf({ storeName: "S", logo: null, items, discount: 30 }).total).toBe(70);
    expect(cartMessageOf({ storeName: "S", logo: null, items, discount: 500 }).total).toBe(0);
  });
  it("sends nothing about cost, stock or customers", () => {
    const m = cartMessageOf({ storeName: "S", logo: null, items: [{ name: "A", price: 1, quantity: 1, unit: "EACH", stock: 9, costPrice: 1 } as never] });
    expect(JSON.stringify(m)).not.toMatch(/stock|cost|customer/i);
  });
});

describe("paidMessageOf", () => {
  it("cash: tendered amount and change", () => {
    expect(paidMessageOf("CASH", 2000, 1750)).toEqual({ total: 1750, paid: 2000, change: 250, paymentType: "CASH" });
    expect(paidMessageOf("CASH", undefined, 1750)).toEqual({ total: 1750, paid: 1750, change: 0, paymentType: "CASH" });
  });
  it("card pays exactly; credit shows the deposit", () => {
    expect(paidMessageOf("CARD", 5000, 1750).paid).toBe(1750);
    expect(paidMessageOf("CREDIT", 500, 1750)).toMatchObject({ paid: 500, change: 0 });
  });
});

describe("parseDisplayMessage", () => {
  it("rejects what is not ours", () => {
    for (const v of [null, 3, "x", {}, { type: "nope" }]) expect(parseDisplayMessage(v)).toBeNull();
  });
  it("cleans a cart and a paid message", () => {
    const c = parseDisplayMessage({ type: "cart", lines: [{ name: "A", quantity: 2, unitPrice: 5, listPrice: 4, lineTotal: 10 }, 5], total: 10, extra: 1 });
    expect(c).toMatchObject({ type: "cart", total: 10 });
    expect((c as CartMessage).lines).toHaveLength(1);
    expect((c as CartMessage).lines[0]).not.toHaveProperty("listPrice");
    expect(parseDisplayMessage({ type: "paid", total: "x", paymentType: "weird" })).toMatchObject({ type: "paid", total: 0, paymentType: "CASH" });
  });
  it("knows the hello / ping pair", () => {
    expect(parseDisplayMessage({ type: "hello" })).toEqual({ type: "hello" });
    expect(parseDisplayMessage({ type: "ping" })).toEqual({ type: "ping" });
  });
});

describe("displayChannelName", () => {
  it("separates stores", () => {
    expect(displayChannelName("a")).not.toBe(displayChannelName("b"));
    expect(displayChannelName("a")).toContain("a");
  });
});

describe("changedLineIndex", () => {
  const a = cart(2).lines;
  it("points at a new line, a bumped quantity, else the last line", () => {
    expect(changedLineIndex(a, cart(3).lines)).toBe(2);
    expect(changedLineIndex(a, [{ ...a[0], quantity: 2 }, a[1]])).toBe(0);
    expect(changedLineIndex(a, a)).toBe(1);
    expect(changedLineIndex(undefined, a)).toBe(1);
    expect(changedLineIndex(a, [])).toBe(-1);
  });
});

describe("reduceDisplay / displayStateOf", () => {
  it("starts on the welcome", () => {
    expect(displayStateOf(initialDisplayStore, 0).kind).toBe("idle");
  });
  it("a basket with lines shows the cart and focuses the new line", () => {
    let s = reduceDisplay(initialDisplayStore, cart(1), 0);
    s = reduceDisplay(s, cart(2), 10);
    const v = displayStateOf(s, 10);
    expect(v.kind).toBe("cart");
    expect(v.focus).toBe(1);
    expect(v.storeName).toBe("Shop");
  });
  it("an empty basket or idle goes back to the welcome", () => {
    let s = reduceDisplay(initialDisplayStore, cart(2), 0);
    expect(displayStateOf(reduceDisplay(s, cart(0), 5), 5).kind).toBe("idle");
    expect(displayStateOf(reduceDisplay(s, { type: "idle" }, 5), 5).kind).toBe("idle");
    s = reduceDisplay(s, cart(0), 5);
    expect(displayStateOf(s, 5).kind).toBe("idle");
  });
  it("paid shows for 8 seconds and then the welcome, with the timing as data", () => {
    const s = reduceDisplay(reduceDisplay(initialDisplayStore, cart(2), 0), { type: "paid", total: 200, paid: 500, change: 300, paymentType: "CASH" }, 1000);
    const v = displayStateOf(s, 1000);
    expect(v.kind).toBe("paid");
    expect(v.idleInMs).toBe(PAID_SCREEN_MS);
    expect(displayStateOf(s, 1000 + PAID_SCREEN_MS - 1).idleInMs).toBe(1);
    expect(displayStateOf(s, 1000 + PAID_SCREEN_MS).kind).toBe("idle");
    expect(displayStateOf(s, 1000 + PAID_SCREEN_MS).storeName).toBe("Shop");
  });
  it("the emptied basket after a sale does not cut the thank-you short, but the next customer does", () => {
    let s = reduceDisplay(initialDisplayStore, { type: "paid", total: 1, paid: 1, change: 0, paymentType: "CARD", storeName: "Shop" }, 0);
    s = reduceDisplay(s, cart(0), 200);
    s = reduceDisplay(s, { type: "idle" }, 300);
    expect(displayStateOf(s, 400).kind).toBe("paid");
    s = reduceDisplay(s, cart(1), 500);
    expect(displayStateOf(s, 500).kind).toBe("cart");
  });
  it("an idle after the thank-you expired is honoured; ping and hello change nothing", () => {
    const s = reduceDisplay(initialDisplayStore, { type: "paid", total: 1, paid: 1, change: 0, paymentType: "CARD" }, 0);
    expect(displayStateOf(reduceDisplay(s, { type: "idle" }, PAID_SCREEN_MS + 1), PAID_SCREEN_MS + 1).kind).toBe("idle");
    expect(reduceDisplay(s, { type: "ping" }, 1)).toBe(s);
    expect(reduceDisplay(s, { type: "hello" }, 1)).toBe(s);
  });
});
