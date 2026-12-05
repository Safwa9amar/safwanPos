import { describe, expect, it } from "vitest";

import { issueText } from "@/lib/sync-issue-text";

describe("issueText", () => {
  it("turns a price difference into one sentence per line", () => {
    const t = issueText({ kind: "price_differs", details: { receipt_no: "2-000481", sale_id: "s1", lines: [{ title: "Milk", charged: 100, catalog: 110, quantity: 2 }] } });
    expect(t).toEqual({ key: "sync.review.kind.price_differs", receiptNo: "2-000481", saleId: "s1", lines: [{ key: "sync.review.line.price", vars: { title: "Milk", charged: 100, catalog: 110, quantity: 2 } }] });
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
