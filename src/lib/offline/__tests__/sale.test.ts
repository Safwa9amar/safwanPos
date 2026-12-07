import { describe, expect, it } from "vitest";

import { buildSale, formatReceiptNo, type BuildSaleInput } from "@/lib/offline/sale";
import type { LocalPack } from "@/lib/offline/types";

const pack: LocalPack = {
  id: "90000000-0000-4000-8000-000000000001", name: "Breakfast", description: null, image: null, price: 300, original_price: 340, savings: 40,
  discount_percent: 12, item_count: 1, max_sellable: 5,
  items: [{ product_id: "p1", name: "Milk", image: null, unit_price: 120, quantity: 1, free_qty: 1, stock: 8 }],
};
const input = (over: Partial<BuildSaleInput> = {}): BuildSaleInput => ({
  saleId: "f0000000-0000-4000-8000-000000000001",
  receiptNo: "2-000481",
  now: new Date("2026-12-06T10:00:00.000Z"),
  storeId: "store-1",
  items: [
    { productId: "p1", name: "Milk", price: 110, quantity: 2, stock: 8, unit: "EACH" },
    { productId: "p2", name: "Rice", price: 249.99, quantity: 0.35, stock: 2.5, unit: "KG" },
  ],
  packs: new Map([[pack.id, pack]]),
  paymentType: "CASH",
  customer: null,
  cashier: { id: "staff-a", name: "Amine" },
  shop: { name: "Sinta", companyProfile: null },
  ...over,
});

describe("buildSale", () => {
  it("numbers receipts <till>-<six digits>", () => {
    expect(formatReceiptNo(2, 481)).toBe("2-000481");
    expect(formatReceiptNo(12, 1234567)).toBe("12-1234567");
  });

  it("totals like the server: each line rounded, then summed", () => {
    const { sale, payload } = buildSale(input());
    expect(sale.totalAmount).toBe(307.5); // 220 + round(249.99 * 0.35 = 87.4965) = 87.50
    expect(sale.amountPaid).toBe(307.5);
    expect(sale.receiptNo).toBe("2-000481");
    expect(sale.saleDate.toISOString()).toBe("2026-12-06T10:00:00.000Z");
    expect(sale.cashier).toEqual({ name: "Amine" });
    expect(payload).toMatchObject({ sale_id: input().saleId, receipt_no: "2-000481", payment_type: "cash" });
    expect(payload.items).toEqual([
      { product_id: "p1", quantity: 2, price: 110, title: "Milk" },
      { product_id: "p2", quantity: 0.35, price: 249.99, title: "Rice" },
    ]);
  });

  it("clamps the discount and records a credit sale's debt on the customer", () => {
    const customer = { id: "c1", name: "Karim", phone: null, balance: 100, creditLimit: 500 } as never;
    const r = buildSale(input({ paymentType: "CREDIT", customer, amountPaid: 50, discount: 7.5, dueDate: "2026-12-20" }));
    expect(r.sale.discount).toBe(7.5);
    expect(r.sale.amountPaid).toBe(50);
    expect(r.debt).toBe(250);
    expect(r.sale.customer).toEqual({ name: "Karim", phone: null });
    expect(r.sale.dueDate?.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(r.payload).toMatchObject({ payment_type: "credit", customer_id: "c1", amount_paid: 50, discount: 7.5, due_date: "2026-12-20" });
    expect(buildSale(input({ discount: 9999 })).sale.discount).toBe(307.5);
  });

  it("sends a pack with its contents and takes the contents from stock", () => {
    const r = buildSale(input({ items: [{ productId: `pack:${pack.id}`, packId: pack.id, name: "Breakfast", price: 300, quantity: 2, stock: 5, unit: "EACH", packItems: [{ name: "Milk", quantity: 1, freeQty: 1 }] }] }));
    expect(r.payload.items).toEqual([{ pack_id: pack.id, quantity: 2, price: 300, name: "Breakfast", items: [{ product_id: "p1", name: "Milk", quantity: 1, free_qty: 1 }] }]);
    expect(r.stockChanges).toEqual([{ productId: "p1", delta: -4 }]);
    expect(r.sale.items[0]).toMatchObject({ productId: null, packId: pack.id, quantity: 2, price: 300, product: { name: "Breakfast", unit: "PACK" } });
  });

  it("refuses a pack this till no longer has, and an empty cart", () => {
    expect(() => buildSale(input({ packs: new Map(), items: [{ productId: `pack:${pack.id}`, packId: pack.id, name: "Breakfast", price: 300, quantity: 1, stock: 5, unit: "EACH" }] }))).toThrow("pack_unavailable");
    expect(() => buildSale(input({ items: [] }))).toThrow("empty_cart");
    expect(() => buildSale(input({ paymentType: "CREDIT" }))).toThrow("customer_required");
  });

  it("lists what leaves the shelf and which lines go below zero", () => {
    const r = buildSale(input({ items: [{ productId: "p2", name: "Rice", price: 200, quantity: 3.25, stock: 2.5, unit: "KG" }] }));
    expect(r.stockChanges).toEqual([{ productId: "p2", delta: -3.25 }]);
    expect(r.soldPastZero).toEqual([{ title: "Rice", stockAfter: -0.75 }]);
  });

  it("sends quantity at 3 decimals and price at 2, and totals with the server's line rule", () => {
    const r = buildSale(input({ items: [{ productId: "p1", name: "Rice", price: 148.7, quantity: 0.25, stock: 9, unit: "KG" }, { productId: "p2", name: "Oil", price: 25.004, quantity: 2.5294, stock: 9, unit: "KG" }] }));
    expect(r.sale.totalAmount).toBe(100.41); // 37.18 + 63.23
    expect(r.payload.items).toMatchObject([{ quantity: 0.25, price: 148.7 }, { quantity: 2.529, price: 25 }]);
  });

  it("refuses what the server would refuse, before anything is saved", () => {
    const one = (over: Record<string, number>) => input({ items: [{ productId: "p1", name: "A", price: 10, quantity: 1, stock: 9, unit: "EACH", ...over }] });
    expect(() => buildSale(one({ quantity: 0.0004 }))).toThrow("invalid_quantity");
    expect(() => buildSale(one({ quantity: 1_000_000 }))).toThrow("invalid_quantity");
    expect(() => buildSale(one({ price: 100_000_000 }))).toThrow("invalid_price");
    expect(() => buildSale(one({ price: -1 }))).toThrow("invalid_price");
    expect(() => buildSale(one({ price: 99_999_999, quantity: 200 }))).toThrow("total_too_large");
    const many = Array.from({ length: 501 }, (_, i) => ({ productId: `p${i}`, name: "A", price: 1, quantity: 1, stock: 9, unit: "EACH" as const }));
    expect(() => buildSale(input({ items: many }))).toThrow("too_many_lines");
  });

  it("cuts long titles to the server's 300 characters", () => {
    const r = buildSale(input({ items: [{ productId: "p1", name: "x".repeat(400), price: 10, quantity: 1, stock: 9, unit: "EACH" }] }));
    expect((r.payload.items[0] as { title: string }).title).toHaveLength(300);
  });

  it("sends manual and list_price only on a line whose price was changed on purpose", () => {
    const { payload, sale } = buildSale(input({
      items: [
        { productId: "p1", name: "Milk", price: 90, listPrice: 110, manual: "discount", quantity: 2, stock: 8, unit: "EACH" },
        { productId: "p2", name: "Rice", price: 250, quantity: 1, stock: 2.5, unit: "KG" },
        { productId: "p3", name: "Oil", price: 100, listPrice: 100, manual: "override", quantity: 1, stock: 3, unit: "EACH" },
      ],
    }));
    expect(payload.items[0]).toEqual({ product_id: "p1", quantity: 2, price: 90, title: "Milk", manual: "discount", list_price: 110 });
    expect(payload.items[1]).toEqual({ product_id: "p2", quantity: 1, price: 250, title: "Rice" });
    expect(payload.items[2]).toEqual({ product_id: "p3", quantity: 1, price: 100, title: "Oil" });
    expect(sale.totalAmount).toBe(530);
    expect(sale.items[0].listPrice).toBe(110);
    expect("listPrice" in sale.items[1]).toBe(false);
  });
});
