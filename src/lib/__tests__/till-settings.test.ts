import { describe, expect, it } from "vitest";

import { DEFAULT_TILL_SETTINGS, MAX_FAVORITES, normalizeTillSettings, parsePrefixes, tillSettingsBody, toggleFavorite } from "@/lib/till-settings";

describe("normalizeTillSettings", () => {
  it("gives the contract defaults for a store that never set anything", () => {
    expect(normalizeTillSettings(undefined)).toEqual(DEFAULT_TILL_SETTINGS);
    expect(normalizeTillSettings({ invoice_title: "x" })).toEqual(DEFAULT_TILL_SETTINGS);
  });
  it("reads every till key", () => {
    expect(normalizeTillSettings({ till_price_edit: "everyone", till_max_discount_percent: 15, scale_enabled: true, scale_prefixes: "21, 22", scale_value: "price", till_favorites: ["a", "b", "a", 3], till_require_session: true })).toEqual({
      priceEdit: "everyone", maxDiscountPercent: 15, scaleEnabled: true, scalePrefixes: ["21", "22"], scaleValue: "price", favorites: ["a", "b"], requireSession: true,
    });
  });
  it("ignores odd values", () => {
    expect(normalizeTillSettings({ till_price_edit: "x", till_max_discount_percent: "abc", scale_enabled: "yes", scale_value: 3, till_favorites: "no", till_require_session: "yes" })).toEqual(DEFAULT_TILL_SETTINGS);
  });
  it("cuts the favourites at 40", () => {
    expect(normalizeTillSettings({ till_favorites: Array.from({ length: 50 }, (_, i) => `p${i}`) }).favorites).toHaveLength(MAX_FAVORITES);
  });
});

describe("parsePrefixes / tillSettingsBody", () => {
  it("keeps only two-digit prefixes between 20 and 29, once", () => {
    expect(parsePrefixes("20, 21;x 35 20 2")).toEqual(["20", "21"]);
  });
  it("builds the PUT body with only the given keys", () => {
    expect(tillSettingsBody({ favorites: ["a"] })).toEqual({ till_favorites: ["a"] });
    expect(tillSettingsBody({ requireSession: true })).toEqual({ till_require_session: true });
    expect(tillSettingsBody({ priceEdit: "everyone", maxDiscountPercent: 12.4, scalePrefixes: ["20", "21"] })).toEqual({ till_price_edit: "everyone", till_max_discount_percent: 12, scale_prefixes: "20,21" });
  });
});

describe("toggleFavorite", () => {
  it("pins last and unpins", () => {
    expect(toggleFavorite(["a"], "b")).toEqual({ favorites: ["a", "b"], changed: true, full: false });
    expect(toggleFavorite(["a", "b"], "a")).toEqual({ favorites: ["b"], changed: true, full: false });
  });
  it("refuses the 41st", () => {
    const full = Array.from({ length: MAX_FAVORITES }, (_, i) => `p${i}`);
    expect(toggleFavorite(full, "new")).toMatchObject({ changed: false, full: true });
    expect(toggleFavorite(full, "p3").favorites).toHaveLength(MAX_FAVORITES - 1);
  });
});
