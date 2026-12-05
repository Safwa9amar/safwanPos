import { describe, expect, it } from "vitest";

import { formatIssueLine, formatLineVars, issueText } from "@/lib/sync-issue-text";

describe("issueText", () => {
  it("turns a price difference into one sentence per line", () => {
    const t = issueText({ kind: "price_differs", details: { receipt_no: "2-000481", sale_id: "s1", lines: [{ title: "Milk", charged: 100, catalog: 110, quantity: 2 }] } });
    expect(t).toEqual({ key: "sync.review.kind.price_differs", receiptNo: "2-000481", saleId: "s1", href: null, keepMine: null, lines: [{ key: "sync.review.line.price", vars: { title: "Milk", charged: 100, catalog: 110, quantity: 2 } }] });
  });
  it("covers every kind the server sends, and an unknown one", () => {
    expect(issueText({ kind: "product_deleted", details: { lines: [{ title: "Old sweet", quantity: 1, price: 50 }] } }).lines[0].key).toBe("sync.review.line.deleted");
    expect(issueText({ kind: "credit_limit_passed", details: { debt: 300, balance_after: 400, credit_limit: 300 } }).lines[0]).toEqual({ key: "sync.review.line.limit", vars: { debt: 300, balance: 400, limit: 300 } });
    expect(issueText({ kind: "customer_missing", details: { debt: 110 } }).lines[0]).toEqual({ key: "sync.review.line.customer", vars: { debt: 110 } });
    expect(issueText({ kind: "late_offline", details: { hours_late: 80 } }).lines[0]).toEqual({ key: "sync.review.line.late", vars: { hours: 80 } });
    expect(issueText({ kind: "receipt_renumbered", details: { receipt_no: "1-000001-F000" } }).lines).toEqual([]);
    expect(issueText({ kind: "operation_refused", details: { op_kind: "sale.create", code: "unrecordable", error: "Too big." } })).toMatchObject({ key: "sync.review.kind.operation_refused", lines: [{ key: "sync.review.line.refused_sale", vars: { error: "Too big.", code: "unrecordable" } }] });
    expect(issueText({ kind: "operation_refused", details: { op_kind: "sale.cancel" } }).lines[0].key).toBe("sync.review.line.refused_cancel");
    expect(issueText({ kind: "operation_refused", details: { op_kind: "x" } }).lines[0].key).toBe("sync.review.line.refused_other");
    expect(issueText({ kind: "something_new", details: {} })).toMatchObject({ key: "sync.review.kind.unknown", lines: [] });
  });
});

describe("issueText — daily money (delegated)", () => {
  it("an edit that clashed shows both values and offers Keep mine", () => {
    const t = issueText({ kind: "edit_conflict", details: { entity: "customer", id: "c1", label: "Karim", fields: [{ field: "name", mine: "Karim B", theirs: "Karim Benali", base: "Karim" }] } });
    expect(t.key).toBe("sync.review.kind.edit_conflict");
    expect(t.href).toBe("/customers/c1");
    expect(t.keepMine).toEqual({ entity: "customer", id: "c1", fields: [{ field: "name", mine: "Karim B", theirs: "Karim Benali" }] });
  });
  it("a refused payment says what was lost; a refused sale keeps the sales wording", () => {
    expect(issueText({ kind: "operation_refused", details: { op_kind: "customer.payment", code: "customer_not_found", amount: 60, name: "Karim", customer_id: "c1" } }).lines[0].key).toBe("sync.review.line.rejected_for");
    expect(issueText({ kind: "operation_refused", details: { op_kind: "sale.create", code: "x", error: "y" } }).lines[0].key).toBe("sync.review.line.refused_sale");
  });
  it("covers the information kinds", () => {
    expect(issueText({ kind: "customer_merged", details: { customer_id: "c1", name: "Karim" } }).lines[0]).toEqual({ key: "sync.review.line.merged", vars: { name: "Karim" } });
  });
  it("formatLineVars is re-exported", () => {
    expect(formatLineVars({ amount: 5 }, { money: (n) => `${n} DA`, date: (i) => i, t: (k) => k })).toEqual({ amount: "5 DA" });
  });
});

describe("issueText — stock (delegated to the catalog wording, only for its own items)", () => {
  it("a refused product / category / stock operation uses the catalog wording", () => {
    for (const op_kind of ["product.update", "category.save", "stock.adjust"]) {
      const t = issueText({ kind: "operation_refused", details: { op_kind, code: "product_not_found" } });
      expect(t.lines[0].key).toBe("sync.review.line.catalog_refused");
    }
  });
  it("does not catch a refused sale or a refused customer payment", () => {
    expect(issueText({ kind: "operation_refused", details: { op_kind: "sale.create", code: "unrecordable" } }).lines[0].key).toBe("sync.review.line.refused_sale");
    expect(issueText({ kind: "operation_refused", details: { op_kind: "customer.payment", code: "not_found" } }).lines[0].key).not.toBe("sync.review.line.catalog_refused");
  });
  it("a product edit conflict gets the catalog wording and Keep mine; a customer one keeps the money wording", () => {
    const p = issueText({ kind: "edit_conflict", details: { entity: "product", entity_id: "p1", title: "Milk", fields: [{ field: "pos_price", mine: 120, theirs: 110 }] } });
    expect(p.lines[0].key).toBe("sync.review.line.catalog_edit");
    expect(p.keepMine).toEqual({ entity: "product", id: "p1", fields: [{ field: "pos_price", mine: 120, theirs: 110 }] });
    expect(issueText({ kind: "edit_conflict", details: { entity: "customer", id: "c1", label: "K", fields: [{ field: "name", mine: "a", theirs: "b" }] } }).lines[0].key).toBe("sync.review.line.edit");
  });
});

describe("issueText — suppliers and purchases come first", () => {
  it("a supplier edit conflict is a supplier item, with Keep mine for the supplier", () => {
    const t = issueText({ kind: "edit_conflict", details: { entity: "supplier", entity_id: "s1", title: "Acme", fields: [{ field: "phone", mine: "1", theirs: "2" }] } });
    expect(t.lines[0].vars).toMatchObject({ field: "sync.review.sfield.phone" });
    expect(t.keepMine).toMatchObject({ entity: "supplier", id: "s1" });
    expect(t.href).toBe("/suppliers/s1");
  });
  it("a refused purchase order uses the supplier wording; a payment edit conflict has no Keep mine", () => {
    expect(issueText({ kind: "operation_refused", details: { op_kind: "po.receive", code: "over_receive", arg: "Milk" } }).lines.map((l) => l.key)).toEqual(["sync.review.line.catalog_refused", "sync.review.line.supplier_arg"]);
    const c = issueText({ kind: "edit_conflict", details: { entity: "supplier_payment", entity_id: "p1", title: "Acme", fields: [{ field: "amount", base: 1, theirs: 2 }] } });
    expect(c.keepMine).toBeNull();
    expect(formatIssueLine(c.lines[0], { money: (n) => "M" + n, date: (s) => s, t: (k) => k })).toMatchObject({ base: "M1", theirs: "M2" });
  });
});

describe("quarantined operations (till_unreadable)", () => {
  const f = { money: (n: number) => "M" + n, date: (s: string) => s, t: (k: string) => `T(${k})` };
  it("a refused sale / customer op / product op names the reason through the reason key, not the English server text", () => {
    const english = "Blink could not read this operation (HTTP 400), so it was set aside.";
    const sale = issueText({ kind: "operation_refused", details: { op_kind: "sale.create", code: "till_unreadable", error: english } });
    expect(formatIssueLine(sale.lines[0], f)).toMatchObject({ error: "T(sync.review.reason.till_unreadable)" });
    for (const op_kind of ["customer.payment", "product.update", "supplier.payment"]) {
      const t = issueText({ kind: "operation_refused", details: { op_kind, code: "till_unreadable", error: english } });
      expect(JSON.stringify(t.lines)).toContain("sync.review.reason.till_unreadable");
    }
  });
});
