import { describe, expect, it } from "vitest";

import { catalogIssueText, formatCatalogLineVars, groupIssues, isCatalogIssue } from "@/lib/offline/catalog-issue-text";

const conflict = {
  kind: "edit_conflict",
  details: { entity: "product", entity_id: "p1", title: "Milk", fields: [
    { field: "pos_price", base: 110, mine: 120, theirs: 130 },
    { field: "barcodes", base: ["1"], mine: ["1", "2"], theirs: ["1", "3"] },
    { field: "expiry_date", base: null, mine: "2026-12-30", theirs: "2026-12-31" },
    { field: "is_available", base: true, mine: false, theirs: true },
    { field: "title", base: "Milk", mine: "Milk 1L", theirs: "Milk 2L" },
  ] },
};

describe("catalogIssueText", () => {
  it("shows both values of an edit conflict, field by field, with a link and what Keep mine re-sends", () => {
    const t = catalogIssueText(conflict)!;
    expect(t).toMatchObject({ key: "sync.review.kind.edit_conflict", title: "Milk", href: "/inventory", receiptNo: null, saleId: null });
    expect(t.lines[0]).toEqual({ key: "sync.review.line.catalog_edit", vars: { title: "Milk", field: "sync.review.pfield.pos_price", kind: "money", mine: 120, theirs: 130 } });
    expect(t.lines[1].vars).toMatchObject({ kind: "list", mine: "1, 2", theirs: "1, 3" });
    expect(t.lines[2].vars).toMatchObject({ kind: "date", mine: "2026-12-30" });
    expect(t.lines[3].vars).toMatchObject({ kind: "bool", mine: 0, theirs: 1 });
    expect(t.lines[4].vars).toMatchObject({ kind: "text", mine: "Milk 1L" });
    expect(t.keepMine).toEqual({ entity: "product", id: "p1", fields: conflict.details.fields.map((f) => ({ field: f.field, mine: f.mine, theirs: f.theirs })) });
  });
  it("an edit conflict with no fields cannot be kept; a supplier conflict is ours too; another entity is not", () => {
    expect(catalogIssueText({ kind: "edit_conflict", details: { entity: "product", entity_id: "p1", fields: [] } })!.keepMine).toBeNull();
    expect(catalogIssueText({ kind: "edit_conflict", details: { entity: "supplier", entity_id: "s1", title: "Acme", fields: [{ field: "phone", mine: "1", theirs: "2" }] } })!.href).toBe("/suppliers/s1");
    expect(catalogIssueText({ kind: "edit_conflict", details: { entity: "customer", entity_id: "c1", fields: [] } })).toBeNull();
    expect(catalogIssueText({ kind: "price_differs", details: {} })).toBeNull();
    expect(isCatalogIssue({ kind: "edit_conflict", details: { entity: "customer" } })).toBe(false);
    expect(isCatalogIssue({ kind: "product_merged", details: {} })).toBe(true);
  });
  it("a refusal says what was refused and why, under either kind the server may use", () => {
    for (const d of [{ op_kind: "product.update", code: "product_not_found", error: "x" }, { own_kind: "product.update", code: "product_not_found", error: "x" }]) {
      for (const kind of ["operation_refused", "rejected_op"]) {
        const t = catalogIssueText({ kind, details: d })!;
        expect(t.key).toBe("sync.review.kind.operation_refused");
        expect(t.lines).toEqual([{ key: "sync.review.line.catalog_refused", vars: { what: "sync.review.op.product.update", reason: "sync.review.reason.product_not_found" } }]);
      }
    }
  });
  it("an operation or reason it does not know falls back to the generic wording", () => {
    const t = catalogIssueText({ kind: "operation_refused", details: { op_kind: "weird.thing", code: "boom" } })!;
    expect(t.lines[0].vars).toEqual({ what: "sync.review.op.other", reason: "sync.review.reason.other" });
  });
  it("a dependent says which record it needed", () => {
    const t = catalogIssueText({ kind: "depends_on_rejected", details: { op_kind: "stock.adjust", root_kind: "product.create", root_code: "barcode_taken", group: "g1" } })!;
    expect(t.key).toBe("sync.review.kind.depends_on_rejected");
    expect(t.lines).toEqual([{ key: "sync.review.line.catalog_depends", vars: { what: "sync.review.op.stock.adjust", root: "sync.review.op.product.create" } }]);
    const missing = catalogIssueText({ kind: "depends_on_rejected", details: { op_kind: "stock.adjust", root_kind: null, reason: "missing" } })!;
    expect(missing.lines[0].vars.root).toBe("sync.review.op.other");
  });
  it("a merged duplicate names both products and the barcode, and links to the one kept", () => {
    const t = catalogIssueText({ kind: "product_merged", details: { title: "Milk", existing_title: "Milk 1L", barcode: "111", entity_id: "p9" } })!;
    expect(t).toMatchObject({ key: "sync.review.kind.product_merged", href: "/inventory" });
    expect(t.lines).toEqual([{ key: "sync.review.line.catalog_merged", vars: { title: "Milk", existing: "Milk 1L", code: "111" } }]);
  });
  it("a suggested online price says what was asked and what stands", () => {
    const t = catalogIssueText({ kind: "price_suggested", details: { title: "Milk", suggested: 130, current: 120, entity_id: "p1" } })!;
    expect(t.lines).toEqual([{ key: "sync.review.line.catalog_suggested", vars: { title: "Milk", suggested: 130, current: 120 } }]);
  });
});

describe("formatCatalogLineVars", () => {
  const f = { money: (n: number) => `${n} DA`, date: (iso: string) => `D(${iso})`, t: (k: string) => `T(${k})` };
  it("turns money, dates, booleans, field and operation names into what the sentence shows", () => {
    expect(formatCatalogLineVars({ field: "sync.review.pfield.pos_price", kind: "money", mine: 120, theirs: null }, f)).toEqual({ field: "T(sync.review.pfield.pos_price)", mine: "120 DA", theirs: "T(sync.review.empty_value)" });
    expect(formatCatalogLineVars({ kind: "date", mine: "2026-12-30", theirs: "2026-12-31" }, f)).toEqual({ mine: "D(2026-12-30)", theirs: "D(2026-12-31)" });
    expect(formatCatalogLineVars({ kind: "bool", mine: 0, theirs: 1 }, f)).toEqual({ mine: "T(sync.review.no)", theirs: "T(sync.review.yes)" });
    expect(formatCatalogLineVars({ what: "sync.review.op.product.update", reason: "sync.review.reason.other", suggested: 130, current: 120 }, f)).toEqual({
      what: "T(sync.review.op.product.update)", reason: "T(sync.review.reason.other)", suggested: "130 DA", current: "120 DA",
    });
  });
});

describe("groupIssues", () => {
  it("lists operations refused for the same reason together, the root first", () => {
    const items = [
      { id: "1", kind: "depends_on_rejected", details: { group: "g1" } },
      { id: "2", kind: "price_differs", details: {} },
      { id: "3", kind: "operation_refused", details: { group: "g1" } },
      { id: "4", kind: "depends_on_rejected", details: { group: "g1" } },
      { id: "5", kind: "operation_refused", details: { group: "g2" } },
    ];
    expect(groupIssues(items).map((g) => [g.group, g.items.map((i) => i.id)])).toEqual([["g1", ["3", "1", "4"]], [null, ["2"]], ["g2", ["5"]]]);
  });
  it("a refusal without dependents is a group of one", () => {
    expect(groupIssues([{ id: "1", kind: "operation_refused", details: { group: "g" } }])).toEqual([{ group: "g", items: [{ id: "1", kind: "operation_refused", details: { group: "g" } }] }]);
  });
});
