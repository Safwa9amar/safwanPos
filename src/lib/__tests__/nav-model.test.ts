import { describe, expect, it } from "vitest";
import { activeLocation, formatCount, navForRole } from "@/lib/nav-model";

const WITH_REPAIRS = { repairs: true, flexy: true };

const ids = (role: Parameters<typeof navForRole>[0]) => navForRole(role, WITH_REPAIRS).map((a) => a.id);
const hrefs = (role: Parameters<typeof navForRole>[0], area: string) =>
  navForRole(role, WITH_REPAIRS).find((a) => a.id === area)?.pages.map((p) => p.href) ?? [];

describe("navForRole", () => {
  it("gives the owner the everyday list, the management areas and settings last", () => {
    expect(ids("owner")).toEqual(["daily", "repairs", "online", "overview", "money", "catalog", "settings"]);
  });
  it("keeps the everyday pages one click away for every role", () => {
    expect(hrefs("owner", "daily")).toEqual(["/home", "/pos", "/inventory", "/customers", "/suppliers", "/reports/history", "/invoices"]);
    expect(hrefs("cashier", "daily")).toEqual(["/home", "/pos", "/inventory", "/customers", "/suppliers"]);
    expect(navForRole("owner").find((a) => a.id === "daily")?.flat).toBe(true);
  });
  it("hides owner-only pages and empty areas from a cashier", () => {
    expect(ids("cashier")).toEqual(["daily", "online", "money", "catalog", "settings"]);
    // A cashier's Blink area is the orders alone (shown as a direct link).
    expect(hrefs("cashier", "online")).toEqual(["/orders"]);
    // One page each: the sidebar shows these as direct links.
    // Home is in the everyday list, so a cashier has no overview area left.
    expect(hrefs("cashier", "overview")).toEqual([]);
    expect(hrefs("cashier", "money")).toEqual(["/debts"]);
    expect(hrefs("cashier", "catalog")).toEqual(["/product-discovery", "/inventory/categories"]);
    expect(hrefs("cashier", "settings")).toEqual(["/settings/sync", "/settings/shortcuts"]);
  });
  it("gives repair staff repairs, money and the settings pages but not store settings", () => {
    expect(ids("repair")).toContain("repairs");
    expect(hrefs("repair", "settings")).toEqual(["/settings/invoice", "/settings/sync", "/settings/shortcuts", "/settings"]);
    expect(hrefs("repair", "money")).toEqual(["/income", "/expenses", "/debts"]);
  });
  it("offers the offline hours page to the owner and managers only", () => {
    expect(hrefs("owner", "settings")).toContain("/settings/offline");
    expect(hrefs("manager", "settings")).toContain("/settings/offline");
    expect(hrefs("cashier", "settings")).not.toContain("/settings/offline");
    expect(hrefs("repair", "settings")).not.toContain("/settings/offline");
  });
  it("keeps account pages (stores, Blink Cash, earnings) for the owner only", () => {
    expect(hrefs("manager", "settings")).not.toContain("/stores");
    expect(hrefs("manager", "online")).not.toContain("/blink-cash");
    expect(hrefs("owner", "settings")).toContain("/stores");
    expect(hrefs("owner", "online")).toEqual(expect.arrayContaining(["/blink-cash", "/earnings"]));
    expect(hrefs("owner", "money")).toEqual(["/income", "/expenses", "/cash-sessions", "/debts", "/zakat"]);
  });
  it("hides switched-off features (repairs) by default", () => {
    expect(navForRole("owner").map((a) => a.id)).not.toContain("repairs");
    expect(navForRole("repair").map((a) => a.id)).not.toContain("repairs");
  });
  it("puts everything about selling on Blink in one area: selling, delivery, Blink money", () => {
    expect(hrefs("owner", "online")).toEqual(["/online", "/orders", "/pricing", "/packs", "/store/riders", "/store?tab=delivery", "/store/customers", "/blink-cash", "/earnings"]);
    expect(navForRole("owner").find((a) => a.id === "online")?.pages.map((p) => p.group)).toEqual(["sell", "sell", "sell", "sell", "delivery", "delivery", "delivery", "blink_money", "blink_money"]);
    expect(hrefs("manager", "online")).toEqual(["/online", "/orders", "/pricing", "/packs", "/store/riders", "/store?tab=delivery", "/store/customers"]);
  });
  it("splits settings into the store and this PC, at the bottom", () => {
    const settings = navForRole("owner").find((a) => a.id === "settings");
    expect(settings?.bottom).toBe(true);
    expect(settings?.pages.map((p) => p.group)).toEqual(["store", "store", "store", "store", "store", "device", "device", "device", "device", "device", "device"]);
  });
  it("offers Backup & restore to the owner only", () => {
    expect(hrefs("owner", "settings")).toContain("/settings/backup");
    for (const r of ["manager", "cashier", "repair"] as const) {
      expect(navForRole(r).flatMap((a) => a.pages.map((p) => p.href))).not.toContain("/settings/backup");
    }
  });
  it("lists every page exactly once", () => {
    const all = navForRole("owner", WITH_REPAIRS, { flexy: true }).flatMap((a) => a.pages.map((p) => p.href));
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(45);
  });
  it("shows the Flexy area only when the server has it on, to owner / manager / cashier, right after the everyday list", () => {
    const on = { flexy: true };
    const areaIds = (role: Parameters<typeof navForRole>[0], caps: { flexy?: boolean } = on) => navForRole(role, WITH_REPAIRS, caps).map((a) => a.id);
    expect(areaIds("owner", {})).not.toContain("flexy");
    expect(areaIds("owner").slice(0, 2)).toEqual(["daily", "flexy"]);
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
    ["/pos", "daily", "/pos"],
    ["/orders/123", "online", "/orders"],
    ["/online", "online", "/online"],
    ["/packs", "online", "/packs"],
    ["/packs/till", "catalog", "/packs/till"],
    ["/inventory", "daily", "/inventory"],
    ["/inventory/categories", "catalog", "/inventory/categories"],
    ["/purchases", "daily", "/suppliers"],
    ["/suppliers/new-purchase-order", "daily", "/suppliers"],
    ["/customers/7", "daily", "/customers"],
    ["/debts", "money", "/debts"],
    ["/repairs/stats", "repairs", "/repairs/stats"],
    ["/repairs/42", "repairs", "/repairs"],
    ["/reports/ai-history", "overview", "/reports"],
    ["/reports/history", "daily", "/reports/history"],
    ["/invoices", "daily", "/invoices"],
    ["/home", "daily", "/home"],
    ["/settings/users", "settings", "/settings/users"],
    ["/settings/profile", "settings", "/settings"],
    ["/settings", "settings", "/settings"],
    ["/stores", "settings", "/stores"],
    ["/stores/new", "settings", "/stores"],
    ["/store", "settings", "/store"],
    ["/store/riders/abc", "online", "/store/riders"],
    ["/store/customers", "online", "/store/customers"],
    ["/blink-cash/pay", "online", "/blink-cash"],
    ["/pricing/p1", "online", "/pricing"],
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
