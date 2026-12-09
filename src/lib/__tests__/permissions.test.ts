import { describe, expect, it } from "vitest";

import type { AuthUser } from "@/lib/blink/types/core";
import { canHoldCosts } from "@/lib/offline/costs";
import { applyActingStaff } from "@/lib/offline/acting-staff";
import { LEGACY_ACTIONS, LEGACY_NAV, LEGACY_ROUTES } from "@/lib/__tests__/legacy-gates";
import { actionPermission, SEARCH_ACTIONS } from "@/components/search/search-actions";
import { NAV_AREAS, navForRole, pagePermission } from "@/lib/nav-model";
import { actorKey, canSee, parsePermAccess, permAccess } from "@/lib/offline/roles";
import {
  DANGEROUS_KEYS, PERMISSION_GROUPS, PERMISSION_KEYS, PRESETS, ROLE_DEFAULTS, ROUTE_RULES, can, cleanOverrides, countGranted, effective,
  mayOpen, overridesFor, permissionFromDenied, presetOf, presetOverrides, presetSet, ruleAllows, ruleForPath, startPageFor,
  type PermSubject, type StaffBaseRole,
} from "@/lib/permissions";

const ROLES: StaffBaseRole[] = ["manager", "cashier", "repair"];
const staff = (role: StaffBaseRole, permissions: Record<string, boolean> | null = null): PermSubject => ({ posRole: role, staff: { permissions } });

describe("keys and defaults", () => {
  it("has the 22 keys of the contract, each in exactly one form group", () => {
    expect(PERMISSION_KEYS).toHaveLength(22);
    expect(new Set(PERMISSION_KEYS).size).toBe(22);
    expect(PERMISSION_GROUPS.flatMap((g) => g.keys).sort()).toEqual([...PERMISSION_KEYS].sort());
    for (const k of DANGEROUS_KEYS) expect(PERMISSION_KEYS).toContain(k);
  });
  it("defines every key for every role; the manager has all of them", () => {
    for (const r of ROLES) expect(Object.keys(ROLE_DEFAULTS[r]).sort()).toEqual([...PERMISSION_KEYS].sort());
    expect(PERMISSION_KEYS.every((k) => ROLE_DEFAULTS.manager[k])).toBe(true);
  });
});

describe("effective / can", () => {
  it("owner always passes; staff = stored override ?? role default; unknown and signed-out never", () => {
    expect(PERMISSION_KEYS.every((k) => effective({ posRole: "owner" }, k))).toBe(true);
    expect(effective(staff("cashier"), "sale_cancel")).toBe(false);
    expect(effective(staff("cashier", { sale_cancel: true }), "sale_cancel")).toBe(true);
    expect(effective(staff("manager", { sale_cancel: false }), "sale_cancel")).toBe(false);
    expect(effective(staff("manager", { sale_cancel: false }), "sale_return")).toBe(true);
    expect(can(null, "till_sell")).toBe(false);
    expect(can(undefined, "till_sell")).toBe(false);
    expect(can({ posRole: "root" }, "till_sell")).toBe(false);
    expect(can({ posRole: null }, "till_sell")).toBe(false);
  });
  it("ignores unknown keys and non-boolean values of a stored row", () => {
    expect(cleanOverrides({ till_sell: false, nope: true, reports: "yes" })).toEqual({ till_sell: false });
    expect(cleanOverrides(null)).toBeNull();
    expect(cleanOverrides([1])).toBeNull();
  });
  it("reads a denied answer's permission", () => {
    expect(permissionFromDenied({ code: "pos_role_denied", permission: "sale_cancel" })).toBe("sale_cancel");
    expect(permissionFromDenied({ code: "pos_role_denied", permission: "bogus" })).toBeNull();
    expect(permissionFromDenied(null)).toBeNull();
  });
});

describe("no overrides = the old role gates", () => {
  const paths = [...new Set([...LEGACY_ROUTES.map((r) => r.path), "/reports/history", "/reports/ai-history", "/inventory/categories", "/inventory/count", "/settings/invoice", "/settings/users/x", "/home", "/repairs/stats", "/repairs/purchases", "/flexy/history", "/store/riders", "/store/customers", "/suppliers/new-purchase-order", "/blink-cash/pay", "/unknown"])];
  const legacyRoles = (path: string) => LEGACY_ROUTES.find((r) => path.startsWith(r.path))?.roles ?? null;
  for (const role of ROLES) {
    it(`middleware gates: ${role}`, () => {
      for (const path of paths) {
        const roles = legacyRoles(path);
        expect(mayOpen(staff(role), path), `${role} ${path}`).toBe(roles === null || roles.includes(role));
      }
    });
    it(`sidebar pages: ${role}`, () => {
      for (const legacy of LEGACY_NAV) {
        const page = NAV_AREAS.flatMap((a) => a.pages).find((p) => p.href === legacy.href);
        expect(page, legacy.href).toBeDefined();
        expect(ruleAllows(staff(role), pagePermission(page!)), `${role} ${legacy.href}`).toBe(legacy.roles.includes(role));
      }
    });
    it(`search palette / quick-create actions: ${role}`, () => {
      expect(SEARCH_ACTIONS).toHaveLength(LEGACY_ACTIONS.length);
      for (const legacy of LEGACY_ACTIONS) {
        const a = SEARCH_ACTIONS.find((x) => x.id === legacy.id)!;
        expect(ruleAllows(staff(role), actionPermission(a)), `${role} ${legacy.id}`).toBe(legacy.roles.includes(role));
      }
    });
    it(`mirrored offline gates (canSee on the old groups and the permission strings): ${role}`, () => {
      for (const legacy of LEGACY_ROUTES) {
        const rule = ROUTE_RULES.find((r) => r.path === legacy.path)!.rule;
        expect(canSee(staff(role), permAccess(rule)), `${role} ${legacy.path}`).toBe(legacy.roles.includes(role));
      }
    });
  }
  it("the owner passes every gate", () => {
    for (const path of paths) expect(mayOpen({ posRole: "owner" }, path)).toBe(true);
  });
  it("a signed-out person passes none, an unknown role none", () => {
    expect(mayOpen(null, "/pos")).toBe(false);
    expect(mayOpen({ posRole: "root" }, "/home")).toBe(false);
  });
});

describe("permissions change the gates", () => {
  it("a cashier granted reports sees /stats and the AI reports but not the money dashboard (needs see_costs too)", () => {
    const u = staff("cashier", { reports: true });
    expect(mayOpen(u, "/stats")).toBe(true);
    expect(mayOpen(u, "/dashboard")).toBe(false);
    expect(mayOpen(staff("cashier", { reports: true, see_costs: true }), "/dashboard")).toBe(true);
  });
  it("a manager without staff_manage or settings loses those pages and their menu entries", () => {
    const u = staff("manager", { staff_manage: false, settings: false });
    expect(mayOpen(u, "/settings/users")).toBe(false);
    expect(mayOpen(u, "/settings/till")).toBe(false);
    const hrefs = navForRole(u).flatMap((a) => a.pages.map((p) => p.href));
    expect(hrefs).not.toContain("/settings/users");
    expect(hrefs).not.toContain("/settings/till");
    expect(hrefs).toContain("/pos");
  });
  it("the menu never offers a page the route gate refuses", () => {
    const sets: (Record<string, boolean> | null)[] = [null, { till_sell: false }, { products_view: false }, { reports: true, see_costs: true }, { online_orders: false, customers: false }];
    for (const set of sets) {
      for (const role of ROLES) {
        const u = staff(role, set);
        for (const a of navForRole(u, undefined, { flexy: true })) for (const p of a.pages) expect(mayOpen(u, p.href.split("?")[0]), `${role} ${p.href}`).toBe(true);
      }
    }
  });
  it("owner-only pages stay owner only whatever a staff row says", () => {
    const all = Object.fromEntries(PERMISSION_KEYS.map((k) => [k, true]));
    for (const p of ["/stores", "/blink-cash", "/earnings", "/account", "/settings/backup", "/flexy/wallet"]) expect(mayOpen(staff("manager", all), p), p).toBe(false);
  });
  it("start page: the first page the person may open (till, orders, products ...)", () => {
    expect(startPageFor({ posRole: "owner" })).toBe("/pos");
    expect(startPageFor(staff("cashier"))).toBe("/pos");
    expect(startPageFor(staff("repair"))).toBe("/pos");
    expect(startPageFor(staff("manager", { till_sell: false, repairs: false }))).toBe("/orders");
    expect(startPageFor(staff("manager", { till_sell: false, repairs: false, online_orders: false }))).toBe("/inventory");
    expect(startPageFor(staff("cashier", presetOverrides("accountant")))).toBe("/inventory");
    const none = Object.fromEntries(PERMISSION_KEYS.map((k) => [k, false]));
    expect(startPageFor(staff("manager", none))).toBe("/settings/profile");
  });
});

describe("offline access strings", () => {
  it("round-trips a rule and honours overrides, and a role-only actor gets the defaults", () => {
    expect(permAccess("sale_cancel")).toBe("perm:sale_cancel");
    expect(parsePermAccess("perm:all:reports,see_costs")).toEqual({ all: ["reports", "see_costs"] });
    expect(parsePermAccess("perm:any:purchases,products_view")).toEqual({ any: ["purchases", "products_view"] });
    expect(parsePermAccess("perm:bogus")).toBeUndefined();
    expect(canSee("cashier", "perm:see_costs")).toBe(false);
    expect(canSee(staff("cashier", { see_costs: true }), "perm:see_costs")).toBe(true);
    expect(canSee(staff("manager", { see_costs: false }), "perm:see_costs")).toBe(false);
    expect(canSee({ posRole: "owner" }, "perm:see_costs")).toBe(true);
    expect(canSee("manager", "perm:nope")).toBe(false);
  });
  it("actorKey changes with the role and the overrides", () => {
    expect(actorKey("cashier")).toBe("cashier");
    expect(actorKey(staff("cashier"))).toBe("cashier");
    expect(actorKey(staff("cashier", { see_costs: true }))).not.toBe(actorKey(staff("cashier")));
    expect(actorKey(null)).toBe("");
  });
});

describe("presets", () => {
  it("a saved type always stores the full explicit set (the server's own role defaults differ slightly)", () => {
    for (const id of ["manager", "cashier", "repair", "senior_cashier"] as const) {
      const o = presetOverrides(id);
      expect(o && Object.keys(o).length).toBe(PERMISSION_KEYS.length);
      expect(o).toEqual(presetSet(id));
    }
  });
  it("match the contract's differences", () => {
    const senior = presetSet("senior_cashier");
    expect(senior.till_discount && senior.sale_return && senior.sales_history && senior.cash_history).toBe(true);
    const stock = presetSet("stock_keeper");
    expect(stock.till_sell).toBe(false);
    expect(stock.stock_adjust && stock.products_manage && stock.purchases && stock.see_costs).toBe(true);
    expect(presetSet("orders_clerk").online_orders).toBe(true);
    expect(presetSet("accountant").reports).toBe(true);
    expect(presetSet("accountant").cash_drawer).toBe(false);
  });
  it("presetOf names the preset a stored role + title + overrides matches, else custom", () => {
    expect(presetOf({ role: "manager" })).toBe("manager");
    expect(presetOf({ role: "cashier", permissions: null })).toBe("cashier");
    expect(presetOf({ role: "cashier", permissions: {} })).toBe("cashier");
    expect(presetOf({ role: "repair" })).toBe("repair");
    for (const p of PRESETS.filter((x) => x.id !== "custom")) {
      for (const lang of ["ar", "fr", "en"] as const) {
        expect(presetOf({ role: p.role, title: p.titles?.[lang] ?? null, permissions: presetOverrides(p.id) }), `${p.id} ${lang}`).toBe(p.id);
      }
    }
    expect(presetOf({ role: "cashier", title: "Night guard", permissions: presetOverrides("senior_cashier") })).toBe("custom");
    expect(presetOf({ role: "cashier", permissions: { see_costs: true } })).toBe("custom");
    expect(presetOf({ role: "manager", permissions: { staff_manage: false } })).toBe("custom");
    expect(presetOf({ role: "cashier", title: "Boss" })).toBe("custom");
  });
  it("overridesFor is the inverse of the effective set and counts what is granted", () => {
    const set = presetSet("accountant");
    expect(overridesFor("cashier", set)).toEqual(presetOverrides("accountant"));
    expect(countGranted("manager", null)).toBe(22);
    expect(countGranted("cashier", presetOverrides("accountant"))).toBe(Object.values(set).filter(Boolean).length);
  });
  it("every route rule uses known keys", () => {
    for (const r of ROUTE_RULES) expect(ruleForPath(r.path)).toBe(ROUTE_RULES.find((x) => r.path.startsWith(x.path))!.rule);
  });
});

describe("who is acting offline and what stays on this PC", () => {
  const base = { id: "u", name: "Owner", phone: null, email: "", avatar: null, posRole: "owner", role: "ADMIN", storeId: "s", tenantId: "s", store: {}, stores: [], staff: null, ownerName: "Owner" } as unknown as AuthUser;
  it("an offline unlock carries the stored overrides of the last sync", () => {
    const acting = applyActingStaff(base, { kind: "staff", staff: { id: "st", name: "Sara", role: "cashier", title: "Stock keeper", permissions: { see_costs: true } } })!;
    expect(acting.posRole).toBe("cashier");
    expect(can(acting, "see_costs")).toBe(true);
    expect(can(acting, "sale_cancel")).toBe(false);
    expect(canHoldCosts(acting)).toBe(true);
  });
  it("costs stay only for the owner and whoever holds see_costs", () => {
    expect(canHoldCosts("owner")).toBe(true);
    expect(canHoldCosts("manager")).toBe(true);
    expect(canHoldCosts("cashier")).toBe(false);
    expect(canHoldCosts(staff("manager", { see_costs: false }))).toBe(false);
    expect(canHoldCosts(null)).toBe(false);
  });
  it("a till row from an older server (no title, no permissions) behaves as the plain role", () => {
    const acting = applyActingStaff(base, { kind: "staff", staff: { id: "st", name: "Old", role: "repair" } })!;
    expect(can(acting, "repairs")).toBe(true);
    expect(can(acting, "till_sell")).toBe(false);
  });
  it("the line-price rule: an explicit till_discount override wins, otherwise the store setting decides for a cashier", async () => {
    const { canChangeLinePrice, priceBounds } = await import("@/lib/line-price");
    expect(canChangeLinePrice(staff("cashier"), { priceEdit: "managers" })).toBe(false);
    expect(canChangeLinePrice(staff("cashier"), { priceEdit: "everyone" })).toBe(true);
    expect(canChangeLinePrice(staff("cashier", { till_discount: true }), { priceEdit: "managers" })).toBe(true);
    expect(canChangeLinePrice(staff("cashier", { till_discount: false }), { priceEdit: "everyone" })).toBe(false);
    expect(canChangeLinePrice(staff("manager", { till_discount: false }), { priceEdit: "managers" })).toBe(false);
    // the max-discount cap still applies to a cashier who was granted discounts, never to a manager
    expect(priceBounds(staff("cashier", { till_discount: true }), { maxDiscountPercent: 10 }, 100)).toEqual({ min: 90, max: 100 });
    expect(priceBounds(staff("manager"), { maxDiscountPercent: 10 }, 100)).toEqual({ min: 0, max: null });
  });
});
