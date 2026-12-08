import { describe, expect, it } from "vitest";

import { LEGACY_ROUTES } from "@/lib/__tests__/legacy-gates";
import { ROLE_GROUPS, ROUTE_ACCESS, canSee, roleMayOpen, rolesForPath } from "@/lib/offline/roles";

describe("role model", () => {
  it("gives each role, with no overrides, the answer the old role gates gave (the middleware's table before permissions)", () => {
    expect(LEGACY_ROUTES.length).toBeGreaterThan(25);
    for (const legacy of LEGACY_ROUTES) {
      const mirrored = ROUTE_ACCESS.find((r) => r.path === legacy.path);
      expect(mirrored, legacy.path).toBeDefined();
      expect(mirrored!.roles, legacy.path).toEqual(legacy.roles);
    }
  });
  it("names the four access groups", () => {
    expect(ROLE_GROUPS.owner).toEqual(["owner"]);
    expect(ROLE_GROUPS.admin).toEqual(["owner", "manager"]);
    expect(ROLE_GROUPS.admin_repair).toEqual(["owner", "manager", "repair"]);
    expect(ROLE_GROUPS.all).toHaveLength(4);
  });
  it("canSee follows the groups; the owner always passes; unknown roles never", () => {
    expect(["owner", "manager", "cashier", "repair"].map((r) => canSee(r, "owner"))).toEqual([true, false, false, false]);
    expect(["owner", "manager", "cashier", "repair"].map((r) => canSee(r, "admin"))).toEqual([true, true, false, false]);
    expect(["owner", "manager", "cashier", "repair"].map((r) => canSee(r, "admin_repair"))).toEqual([true, true, false, true]);
    expect(["owner", "manager", "cashier", "repair"].map((r) => canSee(r, "all"))).toEqual([true, true, true, true]);
    expect([null, undefined, "", "root"].map((r) => canSee(r as never, "all"))).toEqual([false, false, false, false]);
    expect(canSee("cashier", undefined)).toBe(false);
  });
  it("opens routes like the middleware does", () => {
    expect(rolesForPath("/settings/invoice")).toEqual(["owner", "manager", "repair"]);
    expect(rolesForPath("/settings/users/new")).toEqual(["owner", "manager"]);
    expect(rolesForPath("/settings/sync/review")).toEqual(["owner", "manager"]);
    expect(rolesForPath("/settings/sync")).toHaveLength(4);
    expect(rolesForPath("/unknown")).toBeNull();
    expect(roleMayOpen("cashier", "/notifications")).toBe(false);
    expect(roleMayOpen("manager", "/notifications/abc")).toBe(true);
    expect(roleMayOpen("repair", "/expenses")).toBe(true);
    expect(roleMayOpen("cashier", "/flexy")).toBe(true);
    expect(roleMayOpen("repair", "/flexy")).toBe(false);
    expect(roleMayOpen("owner", "/stores")).toBe(true);
    expect(roleMayOpen("manager", "/stores")).toBe(false);
    expect(roleMayOpen(null, "/pos")).toBe(false);
  });
});
