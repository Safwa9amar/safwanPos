/**
 * Blink Library browsing + bulk add. The library is Blink's curated master
 * catalog; a store adds items with its own prices, stock and category while the
 * content (name, photos, barcode) stays the library's.
 */
import type { ApiLibraryProduct } from "./catalog";

export type { ApiLibraryProduct };

/** `/pos/catalog/library` category with its trilingual name + SF-Symbol icon. */
export interface ApiLibraryCategory {
  name_en: string;
  name_fr: string;
  name_ar: string;
  icon: string;
}

export interface LibraryCategory {
  /** English name: the key products reference. */
  key: string;
  /** Name in the UI language. */
  label: string;
  icon: string;
}

export interface ApiLibraryList {
  products: ApiLibraryProduct[];
  categories: string[];
  category_details?: ApiLibraryCategory[];
}

/** Per-item values set in the bulk-add sheet (strings: they come from inputs). */
export interface BulkAddDraft {
  onlinePrice: string;
  posPrice: string;
  stock: string;
  /** Store category name; "" keeps the library's. */
  category: string;
}

export interface BulkAddItemResult {
  libraryId: string;
  ok: boolean;
  error?: string;
  code?: string;
}

type Lang = "en" | "fr" | "ar";
const order = (lang: string): Lang[] => (lang === "ar" ? ["ar", "en", "fr"] : lang === "fr" ? ["fr", "en", "ar"] : ["en", "fr", "ar"]);

/** Library item name / description in the UI language, falling back to the others. */
export function localizedLibraryField(p: ApiLibraryProduct, field: "name" | "description", lang: string): string {
  for (const l of order(lang)) {
    const v = p[`${field}_${l}` as keyof ApiLibraryProduct] as string | null;
    if (v) return v;
  }
  return "";
}

export function toLibraryCategories(list: Pick<ApiLibraryList, "categories" | "category_details">, lang: string): LibraryCategory[] {
  const details = new Map((list.category_details ?? []).map((c) => [c.name_en, c]));
  return list.categories.map((name) => {
    const d = details.get(name);
    const label = d ? (lang === "ar" ? d.name_ar : lang === "fr" ? d.name_fr : d.name_en) || d.name_en : name;
    return { key: name, label, icon: d?.icon || "square.grid.2x2.fill" };
  });
}

/** A draft is addable when its online price is a positive number (library add rule). */
export function parseBulkDraft(d: BulkAddDraft): { ok: true; onlinePrice: number; posPrice?: number; stock?: number; category?: string } | { ok: false; field: "onlinePrice" | "posPrice" | "stock" } {
  const onlinePrice = Number.parseFloat(d.onlinePrice);
  if (!(onlinePrice > 0)) return { ok: false, field: "onlinePrice" };
  let posPrice: number | undefined;
  if (d.posPrice.trim() !== "") {
    posPrice = Number.parseFloat(d.posPrice);
    if (!(posPrice >= 0)) return { ok: false, field: "posPrice" };
  }
  let stock: number | undefined;
  if (d.stock.trim() !== "") {
    stock = Number.parseFloat(d.stock);
    if (!(stock >= 0)) return { ok: false, field: "stock" };
  }
  return { ok: true, onlinePrice, posPrice, stock, category: d.category.trim() || undefined };
}

/** Applies one value to every selected draft (the "same price for all" shortcut). */
export function applyToAll(drafts: Record<string, BulkAddDraft>, patch: Partial<BulkAddDraft>): Record<string, BulkAddDraft> {
  const out: Record<string, BulkAddDraft> = {};
  for (const [id, d] of Object.entries(drafts)) out[id] = { ...d, ...patch };
  return out;
}

/** Map of SF-Symbol names (library_categories.icon) to lucide icon names used by the browser. */
export const CATEGORY_ICON_MAP: Record<string, string> = {
  "cup.and.saucer.fill": "Coffee",
  "fork.knife": "Utensils",
  "wineglass.fill": "Wine",
  "iphone": "Smartphone",
  "desktopcomputer": "Monitor",
  "tv.fill": "Tv",
  "tv.and.hifispeaker.fill": "Tv",
  "camera.fill": "Camera",
  "headphones": "Headphones",
  "gamecontroller.fill": "Gamepad2",
  "tshirt.fill": "Shirt",
  "bag.fill": "ShoppingBag",
  "pills.fill": "Pill",
  "cross.case.fill": "HeartPulse",
  "book.fill": "BookOpen",
  "car.fill": "Car",
  "pawprint.fill": "PawPrint",
  "leaf.fill": "Leaf",
  "leaf.circle.fill": "Leaf",
  "bubbles.and.sparkles.fill": "Sparkles",
  "wand.and.sparkles": "Sparkles",
  "sofa.fill": "Sofa",
  "wrench.and.screwdriver.fill": "Wrench",
  "paintbrush.fill": "Paintbrush",
  "dumbbell.fill": "Dumbbell",
  "gift.fill": "Gift",
  "teddybear.fill": "Blocks",
  "balloon.fill": "PartyPopper",
  "house.fill": "House",
  "tag.fill": "Tag",
  "square.grid.2x2.fill": "LayoutGrid",
};
