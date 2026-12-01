import { describe, expect, it } from "vitest";
import { isRouteEnabled } from "@/lib/features";

describe("isRouteEnabled", () => {
  it("turns off every /repairs route while repairs are switched off", () => {
    for (const p of ["/repairs", "/repairs/42", "/repairs/purchases", "/repairs/stats"]) {
      expect(isRouteEnabled(p, { repairs: false, flexy: true })).toBe(false);
      expect(isRouteEnabled(p, { repairs: true, flexy: true })).toBe(true);
    }
  });
  it("leaves look-alike and other routes alone", () => {
    expect(isRouteEnabled("/repairsx", { repairs: false, flexy: true })).toBe(true);
    expect(isRouteEnabled("/pos", { repairs: false, flexy: true })).toBe(true);
  });
});

describe("flexy switch", () => {
  it("sends every /flexy page back to the till while off", () => {
    for (const p of ["/flexy", "/flexy/history", "/flexy/wallet"]) {
      expect(isRouteEnabled(p, { repairs: true, flexy: false })).toBe(false);
    }
    expect(isRouteEnabled("/flexyx", { repairs: true, flexy: false })).toBe(true);
  });
});
