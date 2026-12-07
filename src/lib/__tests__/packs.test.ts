import { describe, expect, it } from "vitest";

import {
  filterPacks,
  freeUnits,
  isPackRejected,
  isDraftValid,
  matchesChannelFilter,
  packChannels,
  packPricing,
  packReviewBanner,
  packSentForReview,
  toApiPackBody,
  toPack,
  toPackIdeas,
  emptyDraft,
  type ApiPack,
  type ApiPackSuggestion,
} from "@/lib/blink/types/packs";

const api = (over: Partial<ApiPack> = {}): ApiPack => ({
  id: "p1",
  store_id: "s1",
  name: "Pack",
  description: null,
  image: null,
  items: [{ product_id: "a", quantity: 2, qty_promo_enabled: false, buy_qty: 0, get_qty: 0 }],
  discount_enabled: false,
  discount_percent: 0,
  free_delivery: false,
  status: "active",
  review_note: null,
  reviewed_at: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...over,
});

describe("packPricing", () => {
  const prices = { a: 100, b: 250 };
  it("sums price x quantity and applies the % discount rounded", () => {
    const r = packPricing([{ productId: "a", quantity: 2 }, { productId: "b", quantity: 1 }], true, 15, prices);
    expect(r).toMatchObject({ totalItems: 3, original: 450, percent: 15, discount: 68, packPrice: 382 });
  });
  it("ignores the discount while switched off", () => {
    expect(packPricing([{ productId: "a", quantity: 1 }], false, 50, prices).packPrice).toBe(100);
  });
  it("treats unknown products as 0", () => {
    expect(packPricing([{ productId: "zz", quantity: 3 }], false, 0, prices).original).toBe(0);
  });
});

describe("freeUnits", () => {
  const base = { productId: "a", quantity: 5, qtyPromoEnabled: true, buyQty: 2, getQty: 1 };
  it("gives get units per full buy group", () => expect(freeUnits(base)).toBe(2));
  it("is 0 when the promo is off", () => expect(freeUnits({ ...base, qtyPromoEnabled: false })).toBe(0));
});

describe("review rules", () => {
  it("rejected = inactive with a staff note", () => {
    expect(isPackRejected({ status: "inactive", reviewNote: "bad" })).toBe(true);
    expect(isPackRejected({ status: "inactive", reviewNote: null })).toBe(false);
  });
  it("banner", () => {
    expect(packReviewBanner(toPack(api({ status: "under_review" })))).toBe("in_review");
    expect(
      packReviewBanner(toPack(api({ free_delivery: true, reviewed_at: "2026-01-02T00:00:00Z" })))
    ).toBe("free_delivery_ok");
    expect(packReviewBanner(toPack(api()))).toBeNull();
  });
  it("sent for review only on the transition", () => {
    expect(packSentForReview("active", "under_review")).toBe(true);
    expect(packSentForReview("under_review", "under_review")).toBe(false);
    expect(packSentForReview(undefined, "active")).toBe(false);
  });
});

describe("filterPacks", () => {
  const packs = ["active", "under_review", "inactive", "archived"].map((s, i) =>
    toPack(api({ id: String(i), status: s as ApiPack["status"] }))
  );
  it("splits tabs", () => {
    expect(filterPacks(packs, "active")).toHaveLength(1);
    expect(filterPacks(packs, "review")).toHaveLength(1);
    expect(filterPacks(packs, "history")).toHaveLength(2);
    expect(filterPacks(packs, "history", "archived")).toHaveLength(1);
  });
});

describe("mapping", () => {
  it("builds the API body, clamping and dropping an off discount", () => {
    const body = toApiPackBody({
      ...emptyDraft(),
      name: "  X ",
      items: [{ productId: "a", quantity: 0, qtyPromoEnabled: false, buyQty: 2, getQty: 1 }],
      discountEnabled: false,
      discountPercent: 200,
    });
    expect(body.name).toBe("X");
    expect(body.items[0].quantity).toBe(1);
    expect(body.discount_percent).toBe(0);
    expect(body.description).toBeNull();
  });
  it("numbers ideas per kind", () => {
    const s = (id: string, kind: ApiPackSuggestion["kind"]): ApiPackSuggestion => ({
      id, kind, product_ids: [], items: [], discount_percent: 10, original_price: 100, price: 90, params: {},
    });
    const ideas = toPackIdeas([s("1", "starter"), s("2", "starter"), s("3", "top_sellers")]);
    expect(ideas.map((i) => [i.nth, i.sameKind])).toEqual([[1, 2], [2, 2], [1, 1]]);
    expect(ideas[0].discountEnabled).toBe(true);
  });
});

describe("channels", () => {
  const items = [{ productId: "a", quantity: 2, qtyPromoEnabled: false, buyQty: 0, getQty: 0 }];
  const base = { items, discountEnabled: true, discountPercent: 10, sellOnline: true, sellPos: true, posDiscountPercent: null };
  it("defaults absent API fields to sold both places, same discount", () => {
    const p = toPack(api());
    expect([p.sellOnline, p.sellPos, p.posDiscountPercent]).toEqual([true, true, null]);
  });
  it("round-trips the three fields in the body", () => {
    const body = toApiPackBody({ ...emptyDraft(), name: "X", sellOnline: false, sellPos: true, posDiscountPercent: 15 });
    expect([body.sell_online, body.sell_pos, body.pos_discount_percent]).toEqual([false, true, 15]);
    expect(toApiPackBody({ ...emptyDraft(), name: "X" }).pos_discount_percent).toBeNull();
  });
  it("prices each channel with its own prices; the till follows the online discount when unset", () => {
    const c = packChannels(base, { a: 100 }, { a: 120 });
    expect(c.online).toMatchObject({ original: 240, percent: 10, discount: 24, price: 216, sold: true });
    expect(c.pos).toMatchObject({ original: 200, percent: 10, discount: 20, price: 180, sold: true });
  });
  it("uses the till discount when set, 0 meaning none", () => {
    expect(packChannels({ ...base, posDiscountPercent: 25 }, { a: 100 }, { a: 120 }).pos.price).toBe(150);
    expect(packChannels({ ...base, posDiscountPercent: 0 }, { a: 100 }, { a: 120 }).pos.price).toBe(200);
  });
  it("till discount applies even when the online discount is off; reports sold flags", () => {
    const c = packChannels({ ...base, discountEnabled: false, posDiscountPercent: 10, sellOnline: false }, { a: 100 }, { a: 100 });
    expect(c.pos.price).toBe(180);
    expect(c.online.price).toBe(200);
    expect(c.online.sold).toBe(false);
  });
  it("rounds the discount to a whole unit like the server", () => {
    expect(packChannels({ ...base, discountPercent: 15 }, { a: 33 }, { a: 33 }).pos.discount).toBe(Math.round((66 * 15) / 100));
  });
  it("refuses a draft sold nowhere", () => {
    const d = { ...emptyDraft(), name: "X", items };
    expect(isDraftValid(d)).toBe(true);
    expect(isDraftValid({ ...d, sellOnline: false, sellPos: false })).toBe(false);
  });
  it("filters by channel", () => {
    const p = (status: "active" | "under_review" | "inactive", sellOnline: boolean, sellPos: boolean) => ({ status, sellOnline, sellPos });
    expect(matchesChannelFilter(p("active", false, true), "pos")).toBe(true);
    expect(matchesChannelFilter(p("active", false, true), "online")).toBe(false);
    expect(matchesChannelFilter(p("inactive", true, false), "pos")).toBe(false);
    expect(matchesChannelFilter(p("under_review", true, true), "review")).toBe(true);
    expect(matchesChannelFilter(p("inactive", true, true), "all")).toBe(true);
  });
});
