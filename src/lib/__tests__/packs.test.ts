import { describe, expect, it } from "vitest";

import {
  filterPacks,
  freeUnits,
  isPackRejected,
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
