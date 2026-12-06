import { describe, expect, it } from "vitest";

import { AREA_RESOURCES } from "@/locales/areas";
import { ONLINE_ONLY_CONTROLS } from "@/lib/offline/online-only-controls";
import { reviewRowsOf, localToPricingProduct, withReview } from "@/lib/offline/pricing-local";
import { canSee } from "@/lib/offline/roles";
import { libraryKey, ordersKey, priceHistoryKey, scanKey, shouldPollOrders, shouldStoreLibrary, staleLibraryKeys, storeItemKey, STORES_LIST_KEY, LIBRARY_CATEGORIES_KEY } from "@/lib/offline/stores-snapshots";
import { SHELL_WARM_PATHS, shellCacheable, shellKeyOf } from "@/lib/offline/thin-pages";
import { stores } from "@/lib/offline/thin/stores";
import type { PricingProduct } from "@/lib/blink/types/pricing";
import type { LocalProduct } from "@/lib/offline/types";

describe("stores area: thin pages", () => {
  it("registers the 11 pages", () => {
    for (const p of ["/stores", "/stores/new", "/store", "/store/customers", "/store/riders", "/orders", "/pricing", "/product-discovery"]) expect(shellKeyOf(p), p).toBe(p);
    expect(shellKeyOf("/stores/6f1c9a")).toBe("/stores/[id]");
    expect(shellKeyOf("/pricing/6f1c9a")).toBe("/pricing/[id]");
    expect(shellKeyOf("/purchases/scan/6f1c9a")).toBe("/purchases/scan/[id]");
  });
  it("/stores/new is its own shell and never the item shell", () => {
    expect(shellKeyOf("/stores/new")).toBe("/stores/new");
    expect(shellKeyOf("/stores/new")).not.toBe("/stores/[id]");
    expect(shellKeyOf("/stores/new/")).toBe("/stores/new");
    expect(stores.items.find((i) => i.test.test("/stores/new"))?.key).toBe("/stores/[id]"); // the pattern alone would match: the list wins
  });
  it("item pages are cached as documents only, never as navigation payloads", () => {
    for (const p of ["/stores/abc", "/pricing/abc", "/purchases/scan/abc", "/store/riders"]) {
      expect(shellCacheable(p, "")).toBe(true);
      expect(shellCacheable(p, "?__rsc")).toBe(false);
    }
  });
  it("does not capture neighbouring pages that are not thin", () => {
    expect(shellKeyOf("/stores/abc/extra")).toBeNull();
    expect(shellKeyOf("/purchases/scan")).toBeNull();
    expect(shellKeyOf("/pricing/abc/x")).toBeNull();
    expect(shellKeyOf("/store/other")).toBeNull();
  });
  it("warms every shell it registers", () => {
    for (const p of stores.warm) expect(SHELL_WARM_PATHS).toContain(p);
    for (const p of stores.warm) expect(shellKeyOf(p), p).not.toBeNull();
    for (const p of stores.list) expect(stores.warm).toContain(p);
  });
});

describe("stores area: snapshot keys and roles", () => {
  it("names keys stores.<thing>[.<id or params>]", () => {
    expect(STORES_LIST_KEY).toBe("stores.list");
    expect(storeItemKey("a1")).toBe("stores.item.a1");
    expect(ordersKey("active")).toBe("stores.orders.scope=active");
    expect(ordersKey("history")).toBe("stores.orders.scope=history");
    expect(priceHistoryKey("p1")).toBe("stores.pricing.history.p1");
    expect(scanKey("s1")).toBe("stores.scan.s1");
  });
  it("a library search is its own snapshot, the empty one has no params", () => {
    expect(libraryKey("", "")).toBe("stores.library");
    expect(libraryKey(" milk ", "dairy")).toBe("stores.library.category=dairy&q=milk");
    expect(libraryKey("milk", "dairy")).not.toBe(libraryKey("milk", ""));
  });
  it("/stores data is owner-only, pricing and scan costs admin-only", () => {
    expect(canSee("manager", "owner")).toBe(false);
    expect(canSee("owner", "owner")).toBe(true);
    expect(canSee("cashier", "admin")).toBe(false);
    expect(canSee("manager", "admin")).toBe(true);
    expect(canSee("cashier", "all")).toBe(true);
  });
  it("orders are polled only online and with the tab visible", () => {
    expect(shouldPollOrders({ online: true, hidden: false })).toBe(true);
    expect(shouldPollOrders({ online: false, hidden: false })).toBe(false);
    expect(shouldPollOrders({ online: true, hidden: true })).toBe(false);
  });
});

const product = (over: Partial<LocalProduct> = {}): LocalProduct => ({
  id: "p1", title: "Milk", image: "", category: "Dairy", barcodes: ["611"], price: 100, stock: 5, min_stock: 1, sale_unit: "unit", updated_at: "2026-01-01T10:00:00.000Z", ...over,
});

describe("stores area: pricing from the local copy", () => {
  it("maps a local product with the online price, never a cost", () => {
    const p = localToPricingProduct(product({ online_price: 120, blink_price: 110, library_product_id: "L1", photos: ["x.png"] }));
    expect(p).toMatchObject({ id: "p1", name: "Milk", finalPrice: 120, blinkPrice: 110, isFromLibrary: true, image: "x.png", barcode: "611", unit: "unit", reviewStatus: "approved", suggestionStatus: null });
    expect(JSON.stringify(p)).not.toMatch(/cost|margin/i);
  });
  it("falls back to the till price and defaults for rows pulled before the update", () => {
    const p = localToPricingProduct(product());
    expect(p.finalPrice).toBe(100);
    expect(p.blinkPrice).toBe(0);
    expect(p.suggestedPrice).toBeNull();
    expect(p.isFromLibrary).toBe(false);
  });
  it("keeps only products with something to review in the saved review rows", () => {
    const base = localToPricingProduct(product());
    const pending: PricingProduct = { ...base, id: "p2", suggestedPrice: 150, suggestionStatus: "pending" };
    const rejected: PricingProduct = { ...base, id: "p3", reviewStatus: "rejected", reviewNote: "no" };
    expect(reviewRowsOf([base, pending, rejected]).map((r) => r.id)).toEqual(["p2", "p3"]);
  });
  it("lays a review fetched after the local change on top, and ignores an older one", () => {
    const rows = [{ id: "p1", suggestedPrice: 150, suggestionStatus: "pending" as const, reviewStatus: "approved" as const, reviewNote: null }];
    const fresh = withReview([product()], rows, "2026-01-02T00:00:00.000Z")[0];
    expect(fresh.suggestionStatus).toBe("pending");
    expect(fresh.suggestedPrice).toBe(150);
    const older = withReview([product({ updated_at: "2026-01-03T00:00:00.000Z" })], rows, "2026-01-02T00:00:00.000Z")[0];
    expect(older.suggestionStatus).toBeNull();
    expect(withReview([product()], null, null)[0].suggestionStatus).toBeNull();
    expect(withReview([product({ suggestion_status: "pending", suggested_price: 130 })], [], "2026-01-02T00:00:00.000Z")[0].suggestedPrice).toBe(130);
  });
});

describe("stores area: registries", () => {
  it("registers its online-only controls with unique ids", () => {
    const mine = ONLINE_ONLY_CONTROLS.filter((c) => c.part === "stores");
    expect(mine.length).toBeGreaterThanOrEqual(10);
    expect(new Set(ONLINE_ONLY_CONTROLS.map((c) => c.id)).size).toBe(ONLINE_ONLY_CONTROLS.length);
  });
  it("has the same keys in en, fr and ar and all of them are filled", () => {
    const keys = (l: "en" | "fr" | "ar") => Object.keys(AREA_RESOURCES[l]).filter((k) => k.startsWith("storesArea.")).sort();
    expect(keys("en").length).toBeGreaterThan(10);
    expect(keys("fr")).toEqual(keys("en"));
    expect(keys("ar")).toEqual(keys("en"));
    for (const l of ["en", "fr", "ar"] as const) for (const k of keys(l)) expect((AREA_RESOURCES[l] as Record<string, string>)[k].length, `${l} ${k}`).toBeGreaterThan(5);
  });
});

describe("Stage 5 fix B: stores area", () => {
  it("I6: the local pricing list keeps the server's order, newest created first (updated_at stands in for rows pulled before Stage 2)", async () => {
    const { newestFirst } = await import("@/lib/offline/pricing-local");
    const rows = [
      product({ id: "a", created_at: "2026-01-01T00:00:00.000Z" }),
      product({ id: "c", created_at: "2026-03-01T00:00:00.000Z" }),
      product({ id: "b", created_at: "2026-02-01T00:00:00.000Z" }),
      product({ id: "old", created_at: undefined, updated_at: "2026-02-15T00:00:00.000Z" }),
    ];
    expect(newestFirst(rows).map((p) => p.id)).toEqual(["c", "old", "b", "a"]);
    expect(rows.map((p) => p.id)).toEqual(["a", "c", "b", "old"]); // input untouched
  });

  it("I6: after a price is sent the returned product stays on screen until this PC's copy has caught up", async () => {
    const { pricingCaughtUp, PRICING_OVERRIDE_MS } = await import("@/lib/offline/pricing-local");
    const sent = { ...localToPricingProduct(product({ online_price: 120 })), suggestionStatus: "accepted" as const, suggestedPrice: 120 };
    const stillOld = { ...sent, finalPrice: 100 };
    expect(pricingCaughtUp(stillOld, sent)).toBe(false); // the old price must not show next to an "accepted" suggestion
    expect(pricingCaughtUp({ ...sent }, sent)).toBe(true);
    expect(pricingCaughtUp({ ...sent, suggestionStatus: "pending" }, sent)).toBe(false);
    expect(PRICING_OVERRIDE_MS).toBeGreaterThan(0);
  });

  it("M9: only the default library list is kept on this PC; searches and categories are live, and old saved searches are swept", () => {
    expect(shouldStoreLibrary("", "")).toBe(true);
    expect(shouldStoreLibrary("  ", "")).toBe(true);
    expect(shouldStoreLibrary("milk", "")).toBe(false);
    expect(shouldStoreLibrary("", "dairy")).toBe(false);
    expect(staleLibraryKeys(["stores.library", "stores.library.q=milk", "stores.library.category=dairy&q=x", LIBRARY_CATEGORIES_KEY, "stores.list"])).toEqual(["stores.library.q=milk", "stores.library.category=dairy&q=x"]);
  });
});
