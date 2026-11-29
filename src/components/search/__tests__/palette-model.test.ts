import { describe, expect, it } from "vitest";

import type { SearchHit, SearchResponse } from "@/lib/blink/types/search";
import { normalizeSearch } from "@/lib/search-normalize";
import {
  assembleItems,
  detectIntent,
  filterStatic,
  hitToItem,
  keyCommand,
  matchScore,
  moveIndex,
  parseQuery,
  secondaryFor,
  type PaletteItem,
} from "../palette-model";

const hit = (over: Partial<SearchHit>): SearchHit => ({
  kind: "product",
  id: "p1",
  title: "iPhone 15",
  subtitle: "Phones",
  href: "/inventory?q=iphone",
  actions: ["add_to_till"],
  ...over,
});
const stat = (id: string, label: string, section: "pages" | "actions" = "pages"): PaletteItem => ({
  id,
  section,
  icon: (() => null) as never,
  title: label,
  href: `/${id}`,
  haystack: normalizeSearch(label),
});

describe("parseQuery", () => {
  it("reads a prefix and its text", () => {
    expect(parseQuery("p: iphone")).toMatchObject({ prefix: "p", text: "iphone", kinds: ["product"] });
    expect(parseQuery("F:acme")).toMatchObject({ prefix: "f", kinds: ["supplier", "purchase_order"] });
    expect(parseQuery("c:")).toMatchObject({ prefix: "c", text: "" });
  });
  it("ignores unknown prefixes and plain text", () => {
    expect(parseQuery("z: x")).toMatchObject({ prefix: null, text: "z: x" });
    expect(parseQuery("iphone")).toMatchObject({ prefix: null, text: "iphone" });
  });
});

describe("detectIntent", () => {
  it("barcode / phone / ref / text", () => {
    expect(detectIntent("6130000123456")).toBe("barcode");
    expect(detectIntent("0550 12 34 56")).toBe("phone");
    expect(detectIntent("+213550123456")).toBe("phone");
    expect(detectIntent("٠٥٥٠١٢٣٤٥٦")).toBe("phone");
    expect(detectIntent("#1042")).toBe("ref");
    expect(detectIntent("1234")).toBe("text");
    expect(detectIntent("iphone")).toBe("text");
  });
});

describe("matchScore / filterStatic", () => {
  it("ranks exact > starts-with > word-start > contains", () => {
    expect(matchScore("till", "till")).toBe(4);
    expect(matchScore("till screen", "till")).toBe(3);
    expect(matchScore("sales till", "till")).toBe(2);
    expect(matchScore("distillery", "till")).toBe(1);
    expect(matchScore("sales", "till")).toBe(0);
  });
  it("requires every token", () => {
    expect(matchScore("new sale now", "new sale")).toBeGreaterThan(0);
    expect(matchScore("new customer", "new sale")).toBe(0);
  });
  it("orders and caps, accent / Arabic insensitive", () => {
    const items = [stat("a", "My stores"), stat("b", "Stores settings"), stat("c", "Store"), stat("d", "Café")];
    expect(filterStatic(items, "store").map((i) => i.id)).toEqual(["c", "b", "a"]);
    expect(filterStatic(items, "CAFE").map((i) => i.id)).toEqual(["d"]);
    expect(filterStatic(items, "store", 1)).toHaveLength(1);
    expect(filterStatic([stat("x", "المتجر الرئيسية")], "رئيسيه")).toHaveLength(1);
    expect(filterStatic(items, "  ")).toEqual([]);
  });
});

describe("secondaryFor", () => {
  it("follows the spec table, gated on server actions", () => {
    expect(secondaryFor(hit({}))).toEqual({ id: "add_to_till", href: "/pos?add=p1" });
    expect(secondaryFor(hit({ kind: "pack", id: "k9" }))).toEqual({ id: "add_to_till", href: "/pos?pack=k9" });
    expect(secondaryFor(hit({ kind: "customer", id: "c1", actions: ["record_payment"] }))).toEqual({
      id: "record_payment",
      href: "/customers/c1?pay=1",
    });
    expect(secondaryFor(hit({ kind: "order", actions: [] }))).toBeUndefined();
    expect(secondaryFor(hit({ actions: [] }))).toBeUndefined();
  });
});

describe("assembleItems", () => {
  const response: SearchResponse = {
    q: "iph",
    intent: "text",
    top: hit({ id: "p1" }),
    groups: [
      { kind: "customer", hits: [hit({ kind: "customer", id: "c1", title: "Iphone Ali", actions: [] })] },
      { kind: "product", hits: [hit({ id: "p1" }), hit({ id: "p2", title: "iPhone 14" })] },
    ],
  };
  const base = { actions: [stat("act", "iphone setup", "actions")], pages: [stat("pg", "iPhones page")], recentPages: [], recentRecords: [] };

  it("orders top, actions, pages, then kinds in spec order, deduping the top hit", () => {
    const items = assembleItems({ ...base, query: "iph", response });
    expect(items.map((i) => i.section)).toEqual(["top", "actions", "pages", "product", "customer"]);
    expect(items.filter((i) => i.record?.id === "p1")).toHaveLength(1);
  });
  it("hides pages/actions under a prefix", () => {
    const items = assembleItems({ ...base, query: "p: iph", response });
    expect(items.some((i) => i.section === "pages" || i.section === "actions")).toBe(false);
  });
  it("works with no server response (records unavailable)", () => {
    const items = assembleItems({ ...base, query: "iph", response: null });
    expect(items.map((i) => i.section)).toEqual(["actions", "pages"]);
  });
  it("shows recents then quick actions on an empty query, nothing on a lone prefix", () => {
    const rec = hitToItem(hit({}));
    const items = assembleItems({ ...base, query: "", recentRecords: [rec], recentPages: [stat("r", "Orders")], response: null });
    expect(items.map((i) => i.section)).toEqual(["recent", "recent", "actions"]);
    expect(assembleItems({ ...base, query: "c:", response: null })).toEqual([]);
  });
});

describe("keyCommand", () => {
  const ctx = { rtl: false, peekOpen: false, caretAtEnd: true, canPeek: true };
  it("maps the documented keys", () => {
    expect(keyCommand({ key: "ArrowDown" }, ctx)).toBe("next");
    expect(keyCommand({ key: "ArrowUp" }, ctx)).toBe("prev");
    expect(keyCommand({ key: "Enter" }, ctx)).toBe("run");
    expect(keyCommand({ key: "Enter", metaKey: true }, ctx)).toBe("run_secondary");
    expect(keyCommand({ key: "Enter", ctrlKey: true }, ctx)).toBe("run_secondary");
    expect(keyCommand({ key: "Tab" }, ctx)).toBe("peek");
    expect(keyCommand({ key: "ArrowRight" }, ctx)).toBe("peek");
    expect(keyCommand({ key: "Escape" }, ctx)).toBe("close");
  });
  it("Esc and the back arrow close an open peek first", () => {
    const open = { ...ctx, peekOpen: true };
    expect(keyCommand({ key: "Escape" }, open)).toBe("close_peek");
    expect(keyCommand({ key: "ArrowLeft" }, open)).toBe("close_peek");
  });
  it("does not steal the caret keys while typing", () => {
    expect(keyCommand({ key: "ArrowRight" }, { ...ctx, caretAtEnd: false })).toBe("none");
    expect(keyCommand({ key: "ArrowLeft" }, ctx)).toBe("none");
    expect(keyCommand({ key: "Tab" }, { ...ctx, canPeek: false })).toBe("none");
  });
  it("mirrors the arrows in RTL", () => {
    const rtl = { ...ctx, rtl: true };
    expect(keyCommand({ key: "ArrowLeft" }, rtl)).toBe("peek");
    expect(keyCommand({ key: "ArrowRight" }, { ...rtl, peekOpen: true })).toBe("close_peek");
  });
});

describe("moveIndex", () => {
  it("wraps", () => {
    expect(moveIndex(2, 3, "next")).toBe(0);
    expect(moveIndex(0, 3, "prev")).toBe(2);
    expect(moveIndex(5, 0, "next")).toBe(0);
  });
});
