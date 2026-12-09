import { describe, expect, it } from "vitest";

import { PAYMENT_FIELD_KINDS, PRODUCT_FIELD_KINDS, SUPPLIER_FIELD_KINDS, productFieldKind, sameValue, supplierFieldKind } from "@/lib/offline/same-value";

describe("sameValue", () => {
  it("treats null, empty and missing as the same", () => {
    expect(sameValue(null, "")).toBe(true);
    expect(sameValue(undefined, null)).toBe(true);
    expect(sameValue(null, "x")).toBe(false);
    expect(sameValue(0, null, "number")).toBe(false);
    expect(sameValue("", undefined, "money")).toBe(true);
    expect(sameValue(" a", "a")).toBe(false);
  });
  it("compares text as text, so leading zeros count", () => {
    expect(sameValue("007", "7")).toBe(false);
    expect(sameValue("012345678905", "0012345678905")).toBe(false);
    expect(sameValue(["012345678905"], ["0012345678905"], "list")).toBe(false);
    expect(sameValue(["1", "2"], ["1", "2"], "list")).toBe(true);
    expect(sameValue(["1", "2"], ["2", "1"], "list")).toBe(false);
  });
  it("compares numeric kinds as numbers, to 3 decimals", () => {
    expect(sameValue(10, "10.00", "money")).toBe(true);
    expect(sameValue(2.5004, 2.5, "quantity")).toBe(true);
    expect(sameValue(2.501, 2.5, "quantity")).toBe(false);
    expect(sameValue(10.004, 10, "money")).toBe(true);
    expect(sameValue(10.01, 10, "money")).toBe(false);
    expect(sameValue(4.5, "4.5", "number")).toBe(true);
  });
  it("compares booleans strictly and dates by day", () => {
    expect(sameValue(true, false, "boolean")).toBe(false);
    expect(sameValue("2026-12-30T00:00:00Z", "2026-12-30", "date")).toBe(true);
    expect(sameValue("2026-12-30", "2026-12-31", "date")).toBe(false);
  });
  it("knows the product field kinds", () => {
    expect(["barcodes", "pos_price", "min_stock", "expiry_date", "is_available", "title", "image"].map(productFieldKind)).toEqual(["list", "money", "quantity", "date", "boolean", "text", "text"]);
  });
  it("pins the server's kind maps", () => {
    expect(PRODUCT_FIELD_KINDS).toEqual({
      title: "text", description: "text", brand: "text", category: "text", barcodes: "list", pos_price: "money", online_price: "money", cost_price: "money",
      pack_qty: "quantity", pack_price: "money", price_2: "money", price_3: "money", pack_barcodes: "list",
      min_stock: "quantity", sale_unit: "text", production_date: "date", expiry_date: "date", is_available: "boolean", image: "text",
    });
    expect(SUPPLIER_FIELD_KINDS).toEqual({
      name: "text", contact_name: "text", email: "text", phone: "text", address: "text", tax_id: "text", category: "text", payment_terms: "text",
      delivery_schedule: "text", communication_channel: "text", status: "text", logo_url: "text", contract_start_date: "date", contract_end_date: "date",
      monthly_supply_quota: "number", quality_rating: "number", notes: "text",
    });
    expect(PAYMENT_FIELD_KINDS).toEqual({ amount: "money", notes: "text" });
    expect(supplierFieldKind("quality_rating")).toBe("number");
  });
});
