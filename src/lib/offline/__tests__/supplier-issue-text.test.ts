import { describe, expect, it } from "vitest";

import { formatSupplierLineVars, isSupplierIssue, SUPPLIER_ISSUE_KEYS, supplierIssueText } from "@/lib/offline/supplier-issue-text";

describe("isSupplierIssue", () => {
  it("claims supplier kinds, supplier edit conflicts and refusals of supplier operations only", () => {
    expect(isSupplierIssue({ kind: "supplier_overpaid", details: {} })).toBe(true);
    expect(isSupplierIssue({ kind: "supplier_merged", details: {} })).toBe(true);
    expect(isSupplierIssue({ kind: "edit_conflict", details: { entity: "supplier" } })).toBe(true);
    expect(isSupplierIssue({ kind: "edit_conflict", details: { entity: "product" } })).toBe(false);
    expect(isSupplierIssue({ kind: "operation_refused", details: { op_kind: "po.receive" } })).toBe(true);
    expect(isSupplierIssue({ kind: "rejected_op", details: { own_kind: "directPurchase.create" } })).toBe(true);
    expect(isSupplierIssue({ kind: "operation_refused", details: { op_kind: "product.update" } })).toBe(false);
    expect(isSupplierIssue({ kind: "depends_on_rejected", details: { op_kind: "po.create", root_kind: "product.create" } })).toBe(true);
    expect(isSupplierIssue({ kind: "depends_on_rejected", details: { op_kind: "stock.adjust" } })).toBe(false);
    expect(isSupplierIssue({ kind: "price_differs", details: {} })).toBe(false);
  });
});

describe("supplierIssueText", () => {
  it("an overpaid supplier says who owes what and links to them", () => {
    const t = supplierIssueText({ kind: "supplier_overpaid", details: { entity_id: "s1", name: "Acme", balance: -30 } })!;
    expect(t).toEqual({
      key: "sync.review.kind.supplier_overpaid", receiptNo: null, saleId: null, title: "Acme", href: "/suppliers/s1", keepMine: null,
      lines: [{ key: "sync.review.line.supplier_overpaid", vars: { name: "Acme", balance: -30 } }],
    });
  });
  it("a merged supplier names both and links to the one kept", () => {
    const t = supplierIssueText({ kind: "supplier_merged", details: { name: "Acme", existing_name: "ACME Foods", entity_id: "s9" } })!;
    expect(t.href).toBe("/suppliers/s9");
    expect(t.lines).toEqual([{ key: "sync.review.line.supplier_merged", vars: { name: "Acme", existing: "ACME Foods" } }]);
  });
  it("a supplier edit conflict shows both values and can be kept", () => {
    const fields = [{ field: "phone", base: "1", mine: "2", theirs: "3" }, { field: "contract_end_date", base: null, mine: "2027-01-01", theirs: "2027-02-01" }, { field: "monthly_supply_quota", mine: 100, theirs: 200 }];
    const t = supplierIssueText({ kind: "edit_conflict", details: { entity: "supplier", entity_id: "s1", title: "Acme", fields } })!;
    expect(t).toMatchObject({ key: "sync.review.kind.edit_conflict", title: "Acme", href: "/suppliers/s1" });
    expect(t.lines[0]).toEqual({ key: "sync.review.line.catalog_edit", vars: { title: "Acme", field: "sync.review.sfield.phone", kind: "text", mine: "2", theirs: "3" } });
    expect(t.lines[1].vars).toMatchObject({ field: "sync.review.sfield.contract_end_date", kind: "date" });
    expect(t.lines[2].vars).toMatchObject({ kind: "text", mine: 100, theirs: 200 });
    expect(t.keepMine).toEqual({ entity: "supplier", id: "s1", fields: [{ field: "phone", mine: "2", theirs: "3" }, { field: "contract_end_date", mine: "2027-01-01", theirs: "2027-02-01" }, { field: "monthly_supply_quota", mine: 100, theirs: 200 }] });
  });
  it("a conflict with no fields cannot be kept; another entity is not ours", () => {
    expect(supplierIssueText({ kind: "edit_conflict", details: { entity: "supplier", entity_id: "s1", fields: [] } })!.keepMine).toBeNull();
    expect(supplierIssueText({ kind: "edit_conflict", details: { entity: "product", entity_id: "p1", fields: [] } })).toBeNull();
    expect(supplierIssueText({ kind: "price_differs", details: {} })).toBeNull();
  });
  it("a refusal says what and why, and names the product when the server did", () => {
    const t = supplierIssueText({ kind: "operation_refused", details: { group: "g", op_kind: "po.receive", code: "over_receive", error: "x", arg: "Rice", entity_id: "po1" } })!;
    expect(t.key).toBe("sync.review.kind.operation_refused");
    expect(t.lines).toEqual([
      { key: "sync.review.line.catalog_refused", vars: { what: "sync.review.op.po.receive", reason: "sync.review.reason.over_receive" } },
      { key: "sync.review.line.supplier_arg", vars: { arg: "Rice" } },
    ]);
    expect(t.href).toBe("/suppliers");
  });
  it("links each refusal to the most useful page", () => {
    const href = (op_kind: string, extra: Record<string, unknown> = {}) => supplierIssueText({ kind: "operation_refused", details: { op_kind, code: "x", ...extra } })!.href;
    expect(href("supplier.payment.create", { entity_id: "s1" })).toBe("/suppliers/s1");
    expect(href("supplier.delete", { entity_id: "s1", title: "Acme" })).toBe("/suppliers/s1");
    expect(href("po.create", { supplier_id: "s2" })).toBe("/suppliers/s2");
    expect(href("directPurchase.delete")).toBe("/purchases");
    expect(href("supplier.payment.update", { entity_id: "pay1" })).toBe("/suppliers");
  });
  it("an operation or reason it does not know falls back to the generic wording; a refused delete shows the supplier's name", () => {
    const t = supplierIssueText({ kind: "rejected_op", details: { own_kind: "po.delete", code: "boom" } })!;
    expect(t.lines[0].vars).toEqual({ what: "sync.review.op.po.delete", reason: "sync.review.reason.other" });
    const d = supplierIssueText({ kind: "operation_refused", details: { op_kind: "supplier.delete", code: "supplier_in_use", title: "Acme" } })!;
    expect(d.title).toBe("Acme");
    expect(d.lines[0].vars.reason).toBe("sync.review.reason.supplier_in_use");
  });
  it("a dependent names what it needed, using this stage's or the earlier stage's operation names", () => {
    const t = supplierIssueText({ kind: "depends_on_rejected", details: { op_kind: "po.create", root_kind: "product.create", group: "g" } })!;
    expect(t.lines).toEqual([{ key: "sync.review.line.catalog_depends", vars: { what: "sync.review.op.po.create", root: "sync.review.op.product.create" } }]);
    const own = supplierIssueText({ kind: "depends_on_rejected", details: { op_kind: "supplier.payment.create", root_kind: "supplier.create" } })!;
    expect(own.lines[0].vars).toEqual({ what: "sync.review.op.supplier.payment.create", root: "sync.review.op.supplier.create" });
    expect(supplierIssueText({ kind: "depends_on_rejected", details: { op_kind: "po.receive", root_kind: null } })!.lines[0].vars.root).toBe("sync.review.op.other");
  });
  it("lists every key it can return, so the locale files can be checked", () => {
    expect(SUPPLIER_ISSUE_KEYS).toContain("sync.review.kind.supplier_overpaid");
    expect(SUPPLIER_ISSUE_KEYS).toContain("sync.review.op.directPurchase.delete");
    expect(SUPPLIER_ISSUE_KEYS).toContain("sync.review.sfield.contract_start_date");
    expect(SUPPLIER_ISSUE_KEYS).toContain("sync.review.reason.over_receive");
    expect(new Set(SUPPLIER_ISSUE_KEYS).size).toBe(SUPPLIER_ISSUE_KEYS.length);
  });
});

describe("formatSupplierLineVars", () => {
  const f = { money: (n: number) => `${n} DA`, date: (s: string) => `D:${s}`, t: (k: string) => `T:${k}` };
  it("formats the balance as money and leaves the rest to the shared formatter", () => {
    expect(formatSupplierLineVars({ name: "Acme", balance: -30 }, f)).toEqual({ name: "Acme", balance: "-30 DA" });
    expect(formatSupplierLineVars({ what: "sync.review.op.po.receive", reason: "sync.review.reason.over_receive" }, f)).toEqual({ what: "T:sync.review.op.po.receive", reason: "T:sync.review.reason.over_receive" });
    expect(formatSupplierLineVars({ title: "Acme", field: "sync.review.sfield.phone", kind: "text", mine: "", theirs: "3" }, { ...f, t: (k) => (k === "sync.review.empty_value" ? "(empty)" : `T:${k}`) })).toMatchObject({ mine: "(empty)", theirs: "3" });
    expect(formatSupplierLineVars({ arg: "Rice" }, f)).toEqual({ arg: "Rice" });
  });
});
