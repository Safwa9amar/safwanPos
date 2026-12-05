import { describe, expect, it } from "vitest";

import { categoriesOf, localToCustomer, localToProduct } from "@/lib/offline/till-data";
import type { LocalProduct } from "@/lib/offline/types";

const milk: LocalProduct = { id: "p1", title: "Milk", image: "m.jpg", category: "Dairy", barcodes: ["111", "222"], price: 110, stock: 8, min_stock: 2, sale_unit: "each", updated_at: "2026-12-06T10:00:00Z" };

describe("till data", () => {
  it("turns a local product into the product the till components use", () => {
    const p = localToProduct(milk, "store-1");
    expect(p).toMatchObject({ id: "p1", name: "Milk", price: 110, stock: 8, unit: "EACH", categoryId: "Dairy", image: "m.jpg", userId: "store-1", costPrice: null });
    expect(p.barcodes.map((b) => b.code)).toEqual(["111", "222"]);
    expect(p.category).toEqual({ id: "Dairy", name: "Dairy", productCount: 0 });
  });
  it("keeps weighted units and falls back to EACH for an unknown one", () => {
    expect(localToProduct({ ...milk, sale_unit: "kg" }, "s").unit).toBe("KG");
    expect(localToProduct({ ...milk, sale_unit: "crate" }, "s").unit).toBe("EACH");
  });
  it("lists the categories found in the products, by name, with counts", () => {
    const cats = categoriesOf([milk, { ...milk, id: "p2", category: "Dairy" }, { ...milk, id: "p3", category: "Bakery" }, { ...milk, id: "p4", category: "" }]);
    expect(cats).toEqual([{ id: "Bakery", name: "Bakery", productCount: 1 }, { id: "Dairy", name: "Dairy", productCount: 2 }]);
  });
  it("turns a local customer into the customer the payment dialog uses", () => {
    const c = localToCustomer({ id: "c1", name: "Karim", phone: null, balance: 100, credit_limit: 0, updated_at: "2026-12-06T10:00:00Z" });
    expect(c).toMatchObject({ id: "c1", name: "Karim", balance: 100, creditLimit: 0 });
  });
});
