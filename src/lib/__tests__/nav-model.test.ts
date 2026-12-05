import { describe, expect, it } from "vitest";
import { activeLocation, formatCount, navForRole } from "@/lib/nav-model";

const WITH_REPAIRS = { repairs: true, flexy: true };

const ids = (role: Parameters<typeof navForRole>[0]) => navForRole(role, WITH_REPAIRS).map((a) => a.id);
const hrefs = (role: Parameters<typeof navForRole>[0], area: string) =>
  navForRole(role, WITH_REPAIRS).find((a) => a.id === area)?.pages.map((p) => p.href) ?? [];

describe("navForRole", () => {
  it("gives the owner all six areas", () => {
    expect(ids("owner")).toEqual(["sell", "online", "catalog", "customers", "repairs", "money", "store"]);
  });
  it("hides owner-only pages and empty areas from a cashier", () => {
    // Every role gets the Store area because Sync (/settings/sync) is open to all.
    expect(ids("cashier")).toEqual(["sell", "online", "catalog", "customers", "store"]);
    expect(hrefs("cashier", "store")).toEqual(["/settings/sync"]);
    expect(hrefs("cashier", "catalog")).not.toContain("/packs");
    expect(hrefs("cashier", "sell")).not.toContain("/reports/history");
  });
  it("gives repair staff repairs, money and the settings pages but not store settings", () => {
    expect(ids("repair")).toContain("repairs");
    expect(hrefs("repair", "store")).toEqual(["/settings/invoice", "/settings/sync", "/settings"]);
  });
  it("offers the offline hours page to the owner and managers only", () => {
    expect(hrefs("owner", "store")).toContain("/settings/offline");
    expect(hrefs("manager", "store")).toContain("/settings/offline");
    expect(hrefs("cashier", "store")).not.toContain("/settings/offline");
    expect(hrefs("repair", "store")).not.toContain("/settings/offline");
  });
  it("keeps account pages (stores, Blink Cash, earnings) for the owner only", () => {
    expect(hrefs("manager", "store")).not.toContain("/stores");
    expect(hrefs("manager", "money")).not.toContain("/blink-cash");
    expect(hrefs("owner", "store")).toContain("/stores");
    expect(hrefs("owner", "money")).toEqual(expect.arrayContaining(["/blink-cash", "/earnings"]));
  });
  it("hides switched-off features (repairs) by default", () => {
    expect(navForRole("owner").map((a) => a.id)).not.toContain("repairs");
    expect(navForRole("repair").map((a) => a.id)).not.toContain("repairs");
  });
  it("groups everything about online orders in one area", () => {
    expect(hrefs("owner", "online")).toEqual(["/orders", "/store/riders", "/store?tab=delivery", "/store/customers"]);
    expect(hrefs("cashier", "online")).toEqual(["/orders"]);
    expect(hrefs("owner", "sell")).not.toContain("/orders");
  });
  it("offers Backup & restore to the owner only", () => {
    expect(hrefs("owner", "store")).toContain("/settings/backup");
    for (const r of ["manager", "cashier", "repair"] as const) {
      expect(navForRole(r).flatMap((a) => a.pages.map((p) => p.href))).not.toContain("/settings/backup");
    }
  });
  it("shows the Flexy area only when the server has it on, to owner / manager / cashier, next to Sell", () => {
    const on = { flexy: true };
    const areaIds = (role: Parameters<typeof navForRole>[0], caps: { flexy?: boolean } = on) => navForRole(role, WITH_REPAIRS, caps).map((a) => a.id);
    expect(areaIds("owner", {})).not.toContain("flexy");
    expect(areaIds("owner").slice(0, 2)).toEqual(["sell", "flexy"]);
    expect(areaIds("cashier")).toContain("flexy");
    expect(areaIds("manager")).toContain("flexy");
    expect(areaIds("repair")).not.toContain("flexy");
    const pages = navForRole("cashier", WITH_REPAIRS, on).find((a) => a.id === "flexy")?.pages.map((p) => p.href);
    expect(pages).toEqual(["/flexy", "/flexy/history"]);
  });
  it("hides Flexy while its feature switch is off, even when the server has it on", () => {
    expect(navForRole("owner", undefined, { flexy: true }).map((a) => a.id)).not.toContain("flexy");
  });
  it("returns nothing without a role", () => {
    expect(navForRole(undefined)).toEqual([]);
  });
});

describe("activeLocation", () => {
  const areas = navForRole("owner", WITH_REPAIRS);
  it.each([
    ["/pos", "sell", "/pos"],
    ["/orders/123", "online", "/orders"],
    ["/purchases", "catalog", "/suppliers"],
    ["/suppliers/new-purchase-order", "catalog", "/suppliers"],
    ["/repairs/stats", "repairs", "/repairs/stats"],
    ["/repairs/42", "repairs", "/repairs"],
    ["/reports/ai-history", "money", "/reports"],
    ["/reports/history", "sell", "/reports/history"],
    ["/settings/users", "store", "/settings/users"],
    ["/settings/profile", "store", "/settings"],
    ["/settings", "store", "/settings"],
    ["/stores", "store", "/stores"],
    ["/stores/new", "store", "/stores"],
    ["/store", "store", "/store"],
    ["/store/riders/abc", "online", "/store/riders"],
    ["/store/customers", "online", "/store/customers"],
    ["/blink-cash/pay", "money", "/blink-cash"],
    ["/pricing/p1", "catalog", "/pricing"],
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
