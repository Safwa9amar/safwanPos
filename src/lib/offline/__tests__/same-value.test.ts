import { describe, expect, it } from "vitest";

import { sameValue } from "@/lib/offline/same-value";

describe("sameValue", () => {
  it("treats null, empty and missing as the same", () => {
    expect(sameValue(null, "")).toBe(true);
    expect(sameValue(undefined, null)).toBe(true);
    expect(sameValue(null, "x")).toBe(false);
    expect(sameValue(0, null)).toBe(false);
  });
  it("compares numbers as numbers, to 3 decimals", () => {
    expect(sameValue(110, "110.00")).toBe(true);
    expect(sameValue(2.5004, 2.5)).toBe(true);
    expect(sameValue(2.501, 2.5)).toBe(false);
  });
  it("compares arrays in order, booleans strictly, dates by day", () => {
    expect(sameValue(["1", "2"], ["1", "2"])).toBe(true);
    expect(sameValue(["1", "2"], ["2", "1"])).toBe(false);
    expect(sameValue(true, false)).toBe(false);
    expect(sameValue("2026-12-30T00:00:00Z", "2026-12-30")).toBe(true);
    expect(sameValue("2026-12-30", "2026-12-31")).toBe(false);
  });
});
