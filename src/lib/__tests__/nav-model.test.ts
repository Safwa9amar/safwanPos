import { describe, expect, it } from "vitest";
import { activeLocation, formatCount, navForRole } from "@/lib/nav-model";

const ids = (role: Parameters<typeof navForRole>[0]) => navForRole(role).map((a) => a.id);
const hrefs = (role: Parameters<typeof navForRole>[0], area: string) =>
  navForRole(role).find((a) => a.id === area)?.pages.map((p) => p.href) ?? [];

describe("navForRole", () => {
  it("gives the owner all six areas", () => {
    expect(ids("owner")).toEqual(["sell", "catalog", "customers", "repairs", "money", "store"]);
  });
  it("hides owner-only pages and empty areas from a cashier", () => {
    expect(ids("cashier")).toEqual(["sell", "catalog", "customers"]);
    expect(hrefs("cashier", "catalog")).not.toContain("/packs");
    expect(hrefs("cashier", "sell")).not.toContain("/reports/history");
  });
  it("gives repair staff repairs, money and the settings pages but not store settings", () => {
    expect(ids("repair")).toContain("repairs");
    expect(hrefs("repair", "store")).toEqual(["/settings/invoice", "/settings"]);
  });
  it("returns nothing without a role", () => {
    expect(navForRole(undefined)).toEqual([]);
  });
});

describe("activeLocation", () => {
  const areas = navForRole("owner");
  it.each([
    ["/pos", "sell", "/pos"],
    ["/orders/123", "sell", "/orders"],
    ["/purchases", "catalog", "/suppliers"],
    ["/suppliers/new-purchase-order", "catalog", "/suppliers"],
    ["/repairs/stats", "repairs", "/repairs/stats"],
    ["/repairs/42", "repairs", "/repairs"],
    ["/reports/ai-history", "money", "/reports"],
    ["/reports/history", "sell", "/reports/history"],
    ["/settings/users", "store", "/settings/users"],
    ["/settings/profile", "store", "/settings"],
    ["/settings", "store", "/settings"],
  ])("%s -> %s %s", (path, area, href) => {
    expect(activeLocation(areas, path)).toEqual({ areaId: area, href });
  });
  it("returns nulls for an unknown path", () => {
    expect(activeLocation(areas, "/nowhere")).toEqual({ areaId: null, href: null });
  });
});

describe("formatCount", () => {
  it("hides zero/null and caps at 99+", () => {
    expect(formatCount(0)).toBeNull();
    expect(formatCount(null)).toBeNull();
    expect(formatCount(7)).toBe("7");
    expect(formatCount(150)).toBe("99+");
  });
});
