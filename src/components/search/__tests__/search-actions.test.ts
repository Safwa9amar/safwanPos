import { describe, expect, it } from "vitest";

import { isRouteEnabled } from "@/lib/features";

import { actionsForRole } from "../search-actions";

const ids = (r: Parameters<typeof actionsForRole>[0]) => actionsForRole(r).map((a) => a.id);

describe("actionsForRole", () => {
  it("cashiers cannot create packs, repairs, expenses or stores", () => {
    const c = ids("cashier");
    for (const id of ["create_pack", "new_repair", "add_expense", "create_store"]) expect(c).not.toContain(id);
    expect(c).toEqual(expect.arrayContaining(["new_sale", "add_product", "new_customer", "lock_till"]));
  });
  it("repair role gets repairs (when the feature is on) and expenses but not packs", () => {
    expect(ids("repair")).toContain("add_expense");
    expect(ids("repair").includes("new_repair")).toBe(isRouteEnabled("/repairs"));
    expect(ids("repair")).not.toContain("create_pack");
  });
  it("only the owner creates stores", () => {
    expect(ids("owner")).toContain("create_store");
    expect(ids("manager")).not.toContain("create_store");
    expect(ids("manager")).toContain("create_pack");
  });
  it("nothing without a role", () => expect(ids(null)).toEqual([]));
});
