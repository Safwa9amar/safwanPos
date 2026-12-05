import { describe, expect, it } from "vitest";

import { productFieldKind, sameValue } from "@/lib/offline/same-value";

describe("sameValue", () => {
  it("treats null, empty and missing as the same", () => {
    expect(sameValue(null, "")).toBe(true);
    expect(sameValue(undefined, null)).toBe(true);
    expect(sameValue(null, "x")).toBe(false);
    expect(sameValue(0, null, "number")).toBe(false);
  });
  it("compares text as text, so leading zeros count", () => {
    expect(sameValue("007", "7")).toBe(false);
    expect(sameValue("012345678905", "0012345678905")).toBe(false);
    expect(sameValue(["012345678905"], ["0012345678905"], "list")).toBe(false);
    expect(sameValue(["1", "2"], ["1", "2"], "list")).toBe(true);
    expect(sameValue(["1", "2"], ["2", "1"], "list")).toBe(false);
  });
  it("compares numeric kinds as numbers, to 3 decimals", () => {
    expect(sameValue(10, "10.00", "number")).toBe(true);
    expect(sameValue(2.5004, 2.5, "number")).toBe(true);
    expect(sameValue(2.501, 2.5, "number")).toBe(false);
  });
  it("compares booleans strictly and dates by day", () => {
    expect(sameValue(true, false, "boolean")).toBe(false);
    expect(sameValue("2026-12-30T00:00:00Z", "2026-12-30", "date")).toBe(true);
    expect(sameValue("2026-12-30", "2026-12-31", "date")).toBe(false);
  });
  it("knows the product field kinds", () => {
    expect(["barcodes", "pos_price", "min_stock", "expiry_date", "is_available", "title", "image"].map(productFieldKind)).toEqual(["list", "number", "number", "date", "boolean", "text", "text"]);
  });
});
