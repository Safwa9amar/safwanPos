import { describe, expect, it } from "vitest";

import {
  DEFAULT_PRICING_FILTERS,
  activeFilterCount,
  applyPricingFilters,
  distinctCategories,
  parsePriceInput,
  priceOutcome,
  priceStatusOf,
  suggestionNote,
  toPricingProduct,
  type ApiMerchantProduct,
  type PricingProduct,
} from "@/lib/blink/types/pricing";

const api = (over: Partial<ApiMerchantProduct> = {}): ApiMerchantProduct => ({
  id: "p1",
  title: "Milk 1L",
  description: null,
  image: "",
  photos: ["https://x/y.jpg"],
  barcode: "6111",
  brand: "Candia",
  category: "Dairy",
  unit: "L",
  price: "120.00",
  blink_price: 100,
  suggested_price: null,
  suggestion_status: null,
  review_status: "approved",
  review_note: null,
  library_product_id: "lib1",
  is_available: true,
  ...over,
});

describe("toPricingProduct", () => {
  it("maps numbers, photo fallback and library flag", () => {
    const p = toPricingProduct(api());
    expect(p).toMatchObject({ finalPrice: 120, blinkPrice: 100, image: "https://x/y.jpg", isFromLibrary: true, suggestedPrice: null });
  });
  it("treats a product without library id as manual and a missing blink price as 0", () => {
    const p = toPricingProduct(api({ library_product_id: null, blink_price: null, suggested_price: "95" }));
    expect(p.isFromLibrary).toBe(false);
    expect(p.blinkPrice).toBe(0);
    expect(p.suggestedPrice).toBe(95);
  });
});

describe("priceStatusOf", () => {
  it("buckets the suggestion status like the app", () => {
    expect(priceStatusOf("accepted")).toBe("suggested");
    expect(priceStatusOf("pending")).toBe("pending");
    expect(priceStatusOf("rejected")).toBe("rejected");
    expect(priceStatusOf(null)).toBe("not_suggested");
  });
});

describe("applyPricingFilters", () => {
  const list: PricingProduct[] = [
    toPricingProduct(api({ id: "a", title: "Bread", price: 30, category: "Bakery", barcode: "111" })),
    toPricingProduct(api({ id: "b", title: "Cheese", price: 500, category: "Dairy", barcode: "222", suggestion_status: "pending", suggested_price: 450 })),
    toPricingProduct(api({ id: "c", title: "Apple", price: 200, category: "Dairy", barcode: "333", suggestion_status: "rejected", suggested_price: 300 })),
  ];
  const ids = (xs: PricingProduct[]) => xs.map((p) => p.id);

  it("returns everything by default", () => {
    expect(ids(applyPricingFilters(list, DEFAULT_PRICING_FILTERS, ""))).toEqual(["a", "b", "c"]);
  });
  it("filters by category, status and price range", () => {
    expect(ids(applyPricingFilters(list, { ...DEFAULT_PRICING_FILTERS, category: "Dairy" }, ""))).toEqual(["b", "c"]);
    expect(ids(applyPricingFilters(list, { ...DEFAULT_PRICING_FILTERS, statuses: ["pending", "rejected"] }, ""))).toEqual(["b", "c"]);
    expect(ids(applyPricingFilters(list, { ...DEFAULT_PRICING_FILTERS, minPrice: "100", maxPrice: "300" }, ""))).toEqual(["c"]);
  });
  it("searches name and barcode", () => {
    expect(ids(applyPricingFilters(list, DEFAULT_PRICING_FILTERS, "chee"))).toEqual(["b"]);
    expect(ids(applyPricingFilters(list, DEFAULT_PRICING_FILTERS, "333"))).toEqual(["c"]);
  });
  it("sorts", () => {
    expect(ids(applyPricingFilters(list, { ...DEFAULT_PRICING_FILTERS, sort: "price_desc" }, ""))).toEqual(["b", "c", "a"]);
    expect(ids(applyPricingFilters(list, { ...DEFAULT_PRICING_FILTERS, sort: "name_asc" }, ""))).toEqual(["c", "a", "b"]);
  });
  it("counts the active facets", () => {
    expect(activeFilterCount(DEFAULT_PRICING_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_PRICING_FILTERS, category: "Dairy", statuses: ["pending"], minPrice: "5", sort: "name_asc" })).toBe(4);
  });
  it("lists distinct categories, sorted", () => {
    expect(distinctCategories(list)).toEqual(["Bakery", "Dairy"]);
  });
});

describe("price suggestion rules", () => {
  it("applies within ±20 % of Blink's reference, else goes to review", () => {
    const p = { blinkPrice: 100, finalPrice: 150 };
    expect(priceOutcome(p, 120)).toBe("applies");
    expect(priceOutcome(p, 80)).toBe("applies");
    expect(priceOutcome(p, 121)).toBe("review");
    expect(priceOutcome(p, 79)).toBe("review");
  });
  it("falls back to the live price without a Blink reference, and applies anything without any", () => {
    expect(priceOutcome({ blinkPrice: 0, finalPrice: 100 }, 200)).toBe("review");
    expect(priceOutcome({ blinkPrice: 0, finalPrice: 100 }, 110)).toBe("applies");
    expect(priceOutcome({ blinkPrice: 0, finalPrice: 0 }, 5000)).toBe("applies");
  });
  it("parses the price field", () => {
    expect(parsePriceInput("1 250,5")).toBe(1250.5);
    expect(parsePriceInput("0")).toBeNull();
    expect(parsePriceInput("abc")).toBeNull();
    expect(parsePriceInput("")).toBeNull();
  });
  it("explains a pending or rejected suggestion only when there is one", () => {
    expect(suggestionNote({ suggestionStatus: "pending", suggestedPrice: 90 })).toBe("pending");
    expect(suggestionNote({ suggestionStatus: "rejected", suggestedPrice: 90 })).toBe("rejected");
    expect(suggestionNote({ suggestionStatus: "accepted", suggestedPrice: 90 })).toBeNull();
    expect(suggestionNote({ suggestionStatus: "pending", suggestedPrice: null })).toBeNull();
  });
});
