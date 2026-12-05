import { describe, expect, it } from "vitest";

import { actionsForRole, quickCreateSections, SEARCH_ACTIONS } from "@/components/search/search-actions";
import { isRouteEnabled } from "@/lib/features";
import en from "@/locales/en/search.json";
import fr from "@/locales/fr/search.json";
import ar from "@/locales/ar/search.json";

const ids = (role: Parameters<typeof quickCreateSections>[0]) =>
  quickCreateSections(role).flatMap((s) => s.actions.map((a) => a.id));

describe("header Create menu", () => {
  it("shows nothing without a role", () => {
    expect(quickCreateSections(null)).toEqual([]);
    expect(actionsForRole(undefined)).toEqual([]);
  });

  it("owner gets buying, money and the store wizard; lock stays palette-only", () => {
    const owner = ids("owner");
    expect(owner).toEqual(expect.arrayContaining(["new_purchase_order", "scan_invoice", "new_supplier", "add_income", "create_store"]));
    expect(owner).not.toContain("lock_till");
    expect(actionsForRole("owner").map((a) => a.id)).toContain("lock_till");
  });

  it("cashier gets no owner/manager actions", () => {
    const cashier = ids("cashier");
    expect(cashier).toEqual(expect.arrayContaining(["new_sale", "add_product", "new_purchase_order"]));
    for (const id of ["scan_invoice", "create_pack", "add_expense", "add_income", "create_store"]) expect(cashier).not.toContain(id);
  });

  it("hides actions of switched-off features in the menu and the palette", () => {
    const repairsOn = isRouteEnabled("/repairs");
    expect(ids("owner").includes("new_repair")).toBe(repairsOn);
    expect(actionsForRole("owner").some((a) => a.id === "new_repair")).toBe(repairsOn);
  });

  it("keeps sections in display order and drops empty ones", () => {
    const groups = quickCreateSections("cashier").map((s) => s.group);
    expect(groups).toEqual(["sell", "products", "buying"]);
  });

  it("every action label exists in en, fr and ar", () => {
    for (const a of SEARCH_ACTIONS) {
      for (const dict of [en, fr, ar] as Record<string, string>[]) expect(dict[a.labelKey], a.labelKey).toBeTruthy();
    }
  });
});
