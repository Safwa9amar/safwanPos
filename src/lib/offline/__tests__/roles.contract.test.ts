import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { ROLE_GROUPS, ROUTE_ACCESS, canSee, roleMayOpen, rolesForPath } from "@/lib/offline/roles";

/** The middleware's gates, parsed from its source: the browser mirror must not drift. */
function middlewareGates(): { path: string; roles: string[] }[] {
  const src = readFileSync(join(process.cwd(), "src/middleware.ts"), "utf8");
  const consts: Record<string, string[]> = {
    ALL: ["owner", "manager", "cashier", "repair"],
    ADMIN: ["owner", "manager"],
    OWNER: ["owner"],
    ADMIN_REPAIR: ["owner", "manager", "repair"],
  };
  const block = src.slice(src.indexOf("const protectedRoutes"), src.indexOf("];", src.indexOf("const protectedRoutes")));
  return [...block.matchAll(/\{\s*path:\s*"([^"]+)",\s*roles:\s*(\[[^\]]*\]|[A-Z_]+)\s*\}/g)].map((m) => ({
    path: m[1],
    roles: consts[m[2]] ?? [...m[2].matchAll(/"([a-z]+)"/g)].map((x) => x[1]),
  }));
}

describe("role model", () => {
  it("mirrors the middleware's route gates exactly, in the same order", () => {
    const gates = middlewareGates();
    expect(gates.length).toBeGreaterThan(25);
    expect(ROUTE_ACCESS.map((r) => ({ path: r.path, roles: [...r.roles] }))).toEqual(gates);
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
