import { describe, expect, it } from "vitest";

import type { SearchHit, SearchResponse } from "@/lib/blink/types/search";
import { normalizeSearch } from "@/lib/search-normalize";
import {
  assembleItems,
  detectIntent,
  filterStatic,
  hitToItem,
  effectiveSearchText,
  keyCommand,
  quickBasketOf,
  matchScore,
  moveIndex,
  parseQuery,
  quickSellHref,
  quickSellItems,
  sellHighlight,
  secondaryFor,
  type QuickSellProduct,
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

describe("quick sell", () => {
  const product = (over: Partial<QuickSellProduct>): QuickSellProduct => ({ id: "p1", name: "Cannete", barcodes: [], price: 120, stock: 40, unit: "EACH", ...over });
  const catalog = [
    product({ id: "p1", name: "Cannete 33cl" }),
    product({ id: "p2", name: "Cannete 1L", price: 200 }),
    product({ id: "p3", name: "Eggs tray", price: 25, unit: "EACH" }),
    product({ id: "p4", name: "Pommes", price: 300, unit: "KG" }),
  ];
  const base = { actions: [], pages: [], recentPages: [], recentRecords: [] };

  it("builds rows with quantity, unit price, total, stock and the till deep link", () => {
    const rows = quickSellItems("3 * cannete", catalog);
    // Equal matches: the shorter name first.
    expect(rows.map((r) => r.id)).toEqual(["sell:0:p2", "sell:0:p1"]);
    expect(rows[1]).toMatchObject({ section: "sell", title: "Cannete 33cl", href: "/pos?sell=p1&qty=3", quickSell: { quantity: 3, unitPrice: 120, total: 360, stock: 40 } });
    expect(rows[0].quickSell?.total).toBe(600);
  });
  it("caps at 5 rows", () => {
    const many = Array.from({ length: 9 }, (_, i) => product({ id: `m${i}`, name: `Cannete ${i}` }));
    expect(quickSellItems("2*cannete", many)).toHaveLength(5);
  });
  it("rounds a decimal quantity of a whole-unit product and keeps it for a weighed one", () => {
    expect(quickSellItems("2,5 * eggs", catalog)[0].quickSell?.quantity).toBe(3);
    expect(quickSellItems("0,4 * eggs", catalog)[0].quickSell?.quantity).toBe(1);
    const kg = quickSellItems("0,5 * pommes", catalog)[0];
    expect(kg.quickSell).toMatchObject({ quantity: 0.5, total: 150 });
    expect(kg.href).toBe("/pos?sell=p4&qty=0.5");
  });
  it("is empty for text that is not a quick sell or when selling is not allowed", () => {
    expect(quickSellItems("cannete", catalog)).toEqual([]);
    expect(quickSellItems("3*cannete", null)).toEqual([]);
    expect(quickSellItems("3 * zzzzz", catalog)).toEqual([]);
  });
  it("encodes the id in the link", () => {
    expect(quickSellHref("a b", 2)).toBe("/pos?sell=a%20b&qty=2");
  });
  it("puts the sell section first, then the top hit without repeating the sold products", () => {
    const response: SearchResponse = {
      q: "cannete",
      intent: "text",
      top: hit({ id: "p1", title: "Cannete 33cl" }),
      groups: [{ kind: "product", hits: [hit({ id: "p1", title: "Cannete 33cl" }), hit({ id: "p9", title: "Cannete other" })] }],
    };
    const items = assembleItems({ ...base, query: "3 * cannete", response, sellable: catalog });
    expect(items.map((i) => i.id)).toEqual(["sell:0:p2", "sell:0:p1", "product:product:p9"]);
    expect(items[0].section).toBe("sell");
  });
  it("searches pages and actions by the term, not by the whole text", () => {
    const pages = [stat("pg", "Cannete page")];
    const items = assembleItems({ ...base, pages, query: "3 * cannete", response: null, sellable: catalog });
    expect(items.map((i) => i.section)).toEqual(["sell", "sell", "pages"]);
  });
  it("changes nothing without permission, for a prefix, or for a plain query", () => {
    const plain = assembleItems({ ...base, query: "3 * cannete", response: null });
    expect(plain).toEqual([]);
    expect(assembleItems({ ...base, query: "p: 3 * cannete", response: null, sellable: catalog })).toEqual([]);
    expect(assembleItems({ ...base, query: "cannete", response: null, sellable: catalog })).toEqual([]);
  });
});

describe("quick sell basket", () => {
  const product = (id: string, name: string, over: Partial<QuickSellProduct> = {}): QuickSellProduct => ({ id, name, barcodes: [], price: 100, stock: 9, unit: "EACH", ...over });
  const catalog = [product("c1", "Coca-Cola 1L"), product("h1", "Chips Lays"), product("u7", "7 Up 33cl"), product("l1", "Lentille", { unit: "KG" })];

  it("lists the matches of every typed item, in typed order", () => {
    expect(quickSellItems("3 * coca + 10 chips", catalog).map((r) => [r.id, r.quickSell?.quantity])).toEqual([["sell:0:c1", 3], ["sell:1:h1", 10]]);
    expect(quickSellItems("3 coca 0.5 lentil", catalog).map((r) => [r.id, r.quickSell?.quantity])).toEqual([["sell:0:c1", 3], ["sell:1:l1", 0.5]]);
    expect(quickSellItems("3 * coca + 10 chips", catalog).map((r) => [r.quickSell?.typed, r.quickSell?.multi])).toEqual([["3 * coca", true], ["10 chips", true]]);
    expect(quickSellItems("3 * coca + 2 coca", catalog).map((r) => r.id)).toEqual(["sell:0:c1", "sell:1:c1"]);
    expect(quickSellItems("3 * zzzz + 10 chips", catalog).map((r) => r.id)).toEqual(["sell:1:h1"]);
    const one = quickSellItems("10 chips", catalog);
    expect(one).toHaveLength(1);
    expect(one[0].quickSell?.multi).toBe(false);
  });
  it("reads the typed item and product back from a row", () => {
    expect(sellHighlight({ id: "sell:2:ab-1.x", section: "sell" })).toEqual({ index: 2, productId: "ab-1.x" });
    expect(sellHighlight({ id: "product:p1", section: "product" })).toBeNull();
    expect(sellHighlight(undefined)).toBeNull();
  });
  it("searches records for the item being typed", () => {
    expect(effectiveSearchText("3 * coca + 10 chips", true, catalog)).toBe("chips");
    expect(effectiveSearchText("3 * coca + 10 chips", false, catalog)).toBe("3 * coca + 10 chips");
  });
  it("keeps `7 up` a plain search when a product is named so", () => {
    expect(quickBasketOf("7 up", catalog)).toBeNull();
    expect(quickSellItems("7 up", catalog)).toEqual([]);
    expect(quickBasketOf("7 * up", catalog)).not.toBeNull();
    expect(quickBasketOf("7 coca", catalog)).not.toBeNull();
  });
  it("Tab adds an item while a basket is typed, and peeks otherwise", () => {
    const ctx = { rtl: false, peekOpen: false, caretAtEnd: true, canPeek: true };
    expect(keyCommand({ key: "Tab" }, { ...ctx, quickAdd: true })).toBe("add_item");
    expect(keyCommand({ key: "Tab" }, ctx)).toBe("peek");
    expect(keyCommand({ key: "Tab", shiftKey: true }, { ...ctx, quickAdd: true })).toBe("none");
    expect(keyCommand({ key: "Enter" }, { ...ctx, quickAdd: true })).toBe("run");
  });
});
