import { describe, expect, it } from "vitest";

import { startingCost } from "@/lib/purchase-order/model";
import { findByCode, localPurchaseProducts, lookupLocalBarcode, lowStock, searchLocal, usualList, usualProducts } from "@/lib/offline/po-finder";
import type { ApiPurchaseOrder } from "@/lib/blink/types/suppliers";
import type { LocalProductCost, LocalProductFull } from "@/lib/offline/stock-types";

const p = (id: string, title: string, over: Partial<LocalProductFull> = {}): LocalProductFull => ({ id, title, image: "", category: "", barcodes: [`${id}000000`], price: 100, stock: 5, min_stock: 0, sale_unit: "each", updated_at: "u", ...over });
const products = [p("a", "Milk 1L", { brand: "Candia", image: "m.jpg", pos_price: 120 }), p("b", "Rice"), p("c", "Milkshake", { stock: 1, min_stock: 3 }), p("d", "Sugar", { stock: 0, min_stock: 2 })];
const item = (id: string, order: string, product: string, title: string, quantity: number, cost: number) => ({ id, purchase_order_id: order, product_id: product, product_title: title, quantity, received_quantity: 0, cost_price: cost });
const orders = [
  { id: "o1", supplier_id: "s1", status: "completed", order_date: "2026-12-01T00:00:00Z", items: [item("i1", "o1", "a", "Milk 1L", 10, 80)] },
  { id: "o2", supplier_id: "s1", status: "pending", order_date: "2026-12-04T00:00:00Z", items: [item("i2", "o2", "a", "Milk 1L", 5, 85)] },
  { id: "o3", supplier_id: "s2", status: "cancelled", order_date: "2026-12-05T00:00:00Z", items: [item("i3", "o3", "b", "Rice", 1, 9)] },
  { id: "o4", supplier_id: "s2", status: "completed", order_date: "2026-12-03T00:00:00Z", items: [item("i4", "o4", "c", "Milkshake", 2, 30)] },
] as ApiPurchaseOrder[];

describe("po finder basics", () => {
  it("finds by barcode, primary or extra", () => {
    expect(findByCode(products, "a000000")?.id).toBe("a");
    expect(findByCode([p("x", "X", { barcodes: ["1", "2"] })], " 2 ")?.id).toBe("x");
    expect(findByCode(products, "zzz")).toBeUndefined();
  });
  it("ranks name matches: starts with first, then a word, then contains; brand and barcode count", () => {
    expect(searchLocal(products, "milk").map((x) => x.id)).toEqual(["a", "c"]);
    expect(searchLocal(products, "candia").map((x) => x.id)).toEqual(["a"]);
    expect(searchLocal(products, "b000").map((x) => x.id)).toEqual(["b"]);
    expect(searchLocal(products, "").map((x) => x.id)).toEqual(["a", "c", "b", "d"]);
    expect(searchLocal(products, "", 2).length).toBe(2);
  });
  it("ignores accents and case in a search", () => {
    expect(searchLocal([p("e", "Crème fraîche")], "CREME").map((x) => x.id)).toEqual(["e"]);
  });
  it("lists what ran low, emptiest first, only with an alert level", () => {
    expect(lowStock(products).map((x) => x.id)).toEqual(["d", "c"]);
    expect(lowStock([p("z", "Z", { stock: 0, min_stock: 0 })])).toEqual([]);
  });
});

describe("usual products", () => {
  it("knows a supplier's usual products and the last cost it paid (cancelled orders ignored)", () => {
    expect(usualProducts(orders, "s1")).toEqual([{ productId: "a", times: 2, lastQty: 5, lastCost: 85, lastBoughtAt: "2026-12-04T00:00:00Z" }]);
    expect(usualProducts(orders, "s2")).toEqual([{ productId: "c", times: 1, lastQty: 2, lastCost: 30, lastBoughtAt: "2026-12-03T00:00:00Z" }]);
  });
  it("is independent of the order the rows come in, and ranks by how often then how recently", () => {
    const more = [...orders, { id: "o5", supplier_id: "s1", status: "pending", order_date: "2026-12-02T00:00:00Z", items: [item("i5", "o5", "b", "Rice", 1, 9)] }] as ApiPurchaseOrder[];
    expect(usualProducts([...more].reverse(), "s1").map((u) => u.productId)).toEqual(["a", "b"]);
    expect(usualProducts([...orders].reverse(), "s1")[0]).toMatchObject({ lastCost: 85, lastQty: 5 });
  });
});

describe("the screen's product model, from local data", () => {
  const costs: LocalProductCost[] = [{ id: "b", last_cost: 7, avg_cost: 7, value_at_cost: 0, unknown_qty: 0, next_expiry: null, updated_at: "u" }];
  const base = { products, costs, orders, supplierId: "s1" };
  it("maps a product the way the screen shows it", () => {
    const [milk] = localPurchaseProducts({ ...base, query: "milk", tab: "all" });
    expect(milk).toEqual({
      id: "a", name: "Milk 1L", image: "m.jpg", barcode: "a000000", stock: 5, minStock: null, unit: "each", costPrice: 85, posPrice: 120,
      lastCost: 85, lastBoughtAt: new Date("2026-12-04T00:00:00Z"),
    });
  });
  it("All and Mine are the local catalog; Low is what ran low (and is searchable); Library is online only", () => {
    expect(localPurchaseProducts({ ...base, query: "", tab: "all" }).map((x) => x.id)).toEqual(["a", "c", "b", "d"]);
    expect(localPurchaseProducts({ ...base, query: "", tab: "mine" }).map((x) => x.id)).toEqual(["a", "c", "b", "d"]);
    expect(localPurchaseProducts({ ...base, query: "", tab: "low" }).map((x) => x.id)).toEqual(["d", "c"]);
    expect(localPurchaseProducts({ ...base, query: "milk", tab: "low" }).map((x) => x.id)).toEqual(["c"]);
    expect(localPurchaseProducts({ ...base, query: "", tab: "library" })).toEqual([]);
  });
  it("a line starts at the last cost from this supplier, else the held cost, else the last cost anywhere, else 0", () => {
    const cost = (id: string, supplierId: string, held = costs) => startingCost(localPurchaseProducts({ ...base, costs: held, supplierId, query: id, tab: "all" }).find((x) => x.id === id)!);
    expect(cost("a", "s1")).toBe(85); // this supplier's last cost
    expect(cost("a", "s2")).toBe(85); // no history with s2: the last cost anywhere
    expect(cost("b", "s1")).toBe(7); // held cost row
    expect(cost("b", "s1", [])).toBe(0); // cancelled order only: nothing known
    expect(cost("d", "s1")).toBe(0);
  });
  it("without a supplier, only the general cost is known", () => {
    const a = localPurchaseProducts({ ...base, supplierId: null, query: "milk", tab: "all" })[0];
    expect(a.lastCost).toBeNull();
    expect(a.costPrice).toBe(85);
  });
  it("lookup by barcode answers a product or none (the library is asked online only)", () => {
    expect(lookupLocalBarcode({ ...base, code: "a000000" })).toMatchObject({ kind: "product", product: { id: "a", lastCost: 85 } });
    expect(lookupLocalBarcode({ ...base, code: "nope" })).toEqual({ kind: "none", code: "nope" });
  });
  it("usual list joins the order history with the local product", () => {
    const list = usualList({ ...base, supplierId: "s1" });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: "a", name: "Milk 1L", times: 2, lastQty: 5, lastCost: 85, lastBoughtAt: new Date("2026-12-04T00:00:00Z") });
    // A product that was deleted since drops out.
    expect(usualList({ ...base, products: [], supplierId: "s1" })).toEqual([]);
  });
});
