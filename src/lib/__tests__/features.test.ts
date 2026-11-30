import { describe, expect, it } from "vitest";
import { isRouteEnabled } from "@/lib/features";

describe("isRouteEnabled", () => {
  it("turns off every /repairs route while repairs are switched off", () => {
    for (const p of ["/repairs", "/repairs/42", "/repairs/purchases", "/repairs/stats"]) {
      expect(isRouteEnabled(p, { repairs: false })).toBe(false);
      expect(isRouteEnabled(p, { repairs: true })).toBe(true);
    }
  });
  it("leaves look-alike and other routes alone", () => {
    expect(isRouteEnabled("/repairsx", { repairs: false })).toBe(true);
    expect(isRouteEnabled("/pos", { repairs: false })).toBe(true);
  });
});
