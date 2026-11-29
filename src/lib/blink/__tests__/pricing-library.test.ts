import { describe, expect, it } from "vitest";

import { autoAcceptRange, decidePrice, referencePrice, toPriceChange } from "../pricing";
import { applyToAll, localizedLibraryField, parseBulkDraft, toLibraryCategories, type BulkAddDraft } from "../types/library";
import type { ApiLibraryProduct } from "../types/catalog";

describe("pricing", () => {
  it("references Blink's price, else the online price", () => {
    expect(referencePrice(100, 90)).toBe(100);
    expect(referencePrice(null, 90)).toBe(90);
    expect(referencePrice(0, 0)).toBe(0);
  });
  it("computes the ±20% band", () => {
    expect(autoAcceptRange(100)).toEqual({ min: 80, max: 120 });
    expect(autoAcceptRange(0)).toBeNull();
  });
  it("decides applies vs review like the server", () => {
    expect(decidePrice(100, 120)).toBe("applies");
    expect(decidePrice(100, 80)).toBe("applies");
    expect(decidePrice(100, 121)).toBe("review");
    expect(decidePrice(100, 79)).toBe("review");
    expect(decidePrice(0, 5)).toBe("applies");
  });
  it("maps a price change and drops an unchanged blink price", () => {
    const base = { id: "1", old_price: 100, new_price: 80, source: "merchant" as const, changed_at: "2026-10-15T10:00:00Z" };
    expect(toPriceChange({ ...base, old_blink_price: 100, new_blink_price: 100 }).blink).toBeNull();
    expect(toPriceChange({ ...base, old_blink_price: 100, new_blink_price: 90 }).blink).toEqual({ oldPrice: 100, newPrice: 90 });
  });
});

describe("library helpers", () => {
  const draft: BulkAddDraft = { onlinePrice: "150", posPrice: "", stock: "", category: "" };
  it("requires a positive online price", () => {
    expect(parseBulkDraft({ ...draft, onlinePrice: "0" })).toEqual({ ok: false, field: "onlinePrice" });
    expect(parseBulkDraft({ ...draft, onlinePrice: "" })).toEqual({ ok: false, field: "onlinePrice" });
    expect(parseBulkDraft({ ...draft, posPrice: "-1" })).toEqual({ ok: false, field: "posPrice" });
    expect(parseBulkDraft({ ...draft, stock: "x" })).toEqual({ ok: false, field: "stock" });
    expect(parseBulkDraft({ ...draft, posPrice: "140", stock: "5", category: " Drinks " })).toEqual({ ok: true, onlinePrice: 150, posPrice: 140, stock: 5, category: "Drinks" });
  });
  it("applies a patch to every draft", () => {
    expect(applyToAll({ a: draft, b: draft }, { stock: "3" })).toEqual({ a: { ...draft, stock: "3" }, b: { ...draft, stock: "3" } });
  });
  it("localizes names with fallbacks and category labels", () => {
    const p = { name_en: "Milk", name_fr: null, name_ar: "حليب", description_en: null, description_fr: null, description_ar: null } as unknown as ApiLibraryProduct;
    expect(localizedLibraryField(p, "name", "ar")).toBe("حليب");
    expect(localizedLibraryField(p, "name", "fr")).toBe("Milk");
    const cats = toLibraryCategories({ categories: ["Drinks", "Other"], category_details: [{ name_en: "Drinks", name_fr: "Boissons", name_ar: "مشروبات", icon: "cup.and.saucer.fill" }] }, "fr");
    expect(cats).toEqual([
      { key: "Drinks", label: "Boissons", icon: "cup.and.saucer.fill" },
      { key: "Other", label: "Other", icon: "square.grid.2x2.fill" },
    ]);
  });
});

import { runWithConcurrency } from "../bulk";

describe("runWithConcurrency", () => {
  it("keeps order and respects the limit", async () => {
    let active = 0;
    let peak = 0;
    const out = await runWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12]);
    expect(peak).toBeLessThanOrEqual(2);
  });
  it("handles an empty list", async () => {
    expect(await runWithConcurrency([], 3, async () => 1)).toEqual([]);
  });
});
