import { describe, expect, it } from "vitest";

import { cartonCharge, cartonCount, cartonLine, cartonOf, cartonUnitPrice, cartonUnits, lineKey, validateCarton } from "@/lib/carton";
import { unitsInCarts } from "@/lib/cart-math";
import { buildSale, type BuildSaleInput } from "@/lib/offline/sale";

const water = { id: "p1", name: "Water", price: 10, stock: 100, unit: "EACH", packQty: 24, packPrice: 216 };

describe("carton maths", () => {
  it("needs both numbers above zero", () => {
    expect(cartonOf(water)).toEqual({ qty: 24, price: 216 });
    expect(cartonOf({ packQty: 24, packPrice: null })).toBeNull();
    expect(cartonOf({ packQty: 0, packPrice: 5 })).toBeNull();
    expect(cartonOf({})).toBeNull();
  });
  it("unit price inside = carton price / qty to the cent", () => {
    expect(cartonUnitPrice(216, 24)).toBe(9);
    expect(cartonUnitPrice(100, 3)).toBe(33.33);
  });
  it("reports what the till really charges when it does not divide evenly", () => {
    expect(cartonCharge(216, 24)).toEqual({ unit: 9, total: 216, exact: true });
    expect(cartonCharge(100, 3)).toEqual({ unit: 33.33, total: 99.99, exact: false });
  });
});

describe("carton line", () => {
  it("is a quantity of pack_qty at the unit price inside, sent as a typed price over the till price", () => {
    const line = cartonLine(water)!;
    expect(line).toMatchObject({ productId: "p1", quantity: 24, price: 9, listPrice: 10, manual: "override", carton: { qty: 24, price: 9 } });
    expect(cartonLine(water, 2)!.quantity).toBe(48);
    expect(cartonLine({ ...water, packQty: null })).toBeNull();
  });
  it("tells the carton line from the loose line of the same product", () => {
    const loose = { productId: "p1", name: "Water", price: 10, quantity: 3, stock: 100, unit: "EACH" as const };
    expect(lineKey(loose)).toBe("p1");
    expect(lineKey(cartonLine(water)!)).toBe("p1#carton");
    expect(cartonCount(cartonLine(water, 3)!)).toBe(3);
    expect(cartonCount(loose)).toBe(0);
    expect(cartonUnits({ qty: 24 }, 2)).toBe(48);
  });
  it("counts its units against the stock like loose ones", () => {
    const loose = { productId: "p1", name: "Water", price: 10, quantity: 3, stock: 100, unit: "EACH" as const };
    expect(unitsInCarts([{ items: [loose, cartonLine(water, 2)!] }]).get("p1")).toBe(51);
  });
  it("is sold as an override of the till price; stock leaves by pack_qty; loose and carton lines of one product both go", () => {
    const loose = { productId: "p1", name: "Water", price: 10, quantity: 3, stock: 100, unit: "EACH" as const };
    const input: BuildSaleInput = {
      saleId: "s", receiptNo: "1-1", now: new Date(), storeId: "st", items: [loose, cartonLine(water)!], packs: new Map(), paymentType: "CASH", customer: null,
      cashier: { id: null, name: null }, shop: { name: null, companyProfile: null },
    };
    const r = buildSale(input);
    expect(r.payload.items).toEqual([
      { product_id: "p1", quantity: 3, price: 10, title: "Water" },
      { product_id: "p1", quantity: 24, price: 9, title: "Water", manual: "override", list_price: 10 },
    ]);
    expect(r.sale.totalAmount).toBe(246);
    expect(r.stockChanges).toEqual([{ productId: "p1", delta: -27 }]);
  });
  it("warns once per product when two lines take it past zero", () => {
    const loose = { productId: "p1", name: "Water", price: 10, quantity: 10, stock: 30, unit: "EACH" as const };
    const input: BuildSaleInput = {
      saleId: "s", receiptNo: "1-1", now: new Date(), storeId: "st", items: [loose, { ...cartonLine({ ...water, stock: 30 })! }], packs: new Map(), paymentType: "CASH", customer: null,
      cashier: { id: null, name: null }, shop: { name: null, companyProfile: null },
    };
    expect(buildSale(input).soldPastZero).toEqual([{ title: "Water", stockAfter: -4 }]);
  });
});

describe("validateCarton", () => {
  const ok = { qty: 24, price: 216, codes: ["999"], unitCodes: ["111"] };
  it("accepts nothing, or a full carton", () => {
    expect(validateCarton({ qty: null, price: null, codes: [""], unitCodes: [] })).toBeNull();
    expect(validateCarton(ok)).toBeNull();
    expect(validateCarton({ ...ok, codes: [] })).toBeNull();
  });
  it("wants qty and price together", () => {
    expect(validateCarton({ ...ok, price: null })).toBe("pair");
    expect(validateCarton({ ...ok, qty: null })).toBe("pair");
    expect(validateCarton({ qty: null, price: null, codes: ["9"], unitCodes: [] })).toBe("pair");
  });
  it("wants qty and price above zero", () => {
    expect(validateCarton({ ...ok, qty: 0 })).toBe("qty");
    expect(validateCarton({ ...ok, price: -1 })).toBe("price");
  });
  it("refuses a carton code that is one of the product's unit codes", () => {
    expect(validateCarton({ ...ok, codes: [" 111 "] })).toBe("code_is_unit");
  });
});
