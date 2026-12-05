import { describe, expect, it } from "vitest";

import { formatLineVars, moneyIssueText as rawText } from "@/lib/offline/money-issue-text";

const moneyIssueText = (issue: { kind: string; details: Record<string, unknown> }) => {
  const r = rawText(issue);
  if (!r) throw new Error(`no wording for ${issue.kind}`);
  return r;
};

describe("issueText — daily money", () => {
  it("an edit that clashed shows both values, and what Keep mine would re-send", () => {
    const t = moneyIssueText({
      kind: "edit_conflict",
      details: {
        entity: "customer", id: "c1", label: "Karim",
        fields: [
          { field: "name", mine: "Karim B", theirs: "Karim Benali", base: "Karim" },
          { field: "email", mine: "a@b.c", theirs: null, base: null, reason: "email_taken" },
          { field: "credit_limit", mine: 500, theirs: 300, base: 200 },
        ],
      },
    });
    expect(t.key).toBe("sync.review.kind.edit_conflict");
    expect(t.href).toBe("/customers/c1");
    expect(t.lines).toEqual([
      { key: "sync.review.line.edit", vars: { label: "Karim", field: "name", kind: "text", mine: "Karim B", theirs: "Karim Benali" } },
      { key: "sync.review.line.blocked.email_taken", vars: { label: "Karim", field: "email", mine: "a@b.c" } },
      { key: "sync.review.line.edit", vars: { label: "Karim", field: "credit_limit", kind: "money", mine: 500, theirs: 300 } },
    ]);
    expect(t.keepMine).toEqual({ entity: "customer", id: "c1", fields: [{ field: "name", mine: "Karim B", theirs: "Karim Benali" }, { field: "credit_limit", mine: 500, theirs: 300 }] });
  });
  it("a category clash shows names, not ids", () => {
    const t = moneyIssueText({ kind: "edit_conflict", details: { entity: "expense", id: "e1", label: "Lamp", fields: [{ field: "category_id", mine: "k1", theirs: "k2", base: "k0", mine_label: "Rent", theirs_label: "Bills" }] } });
    expect(t.lines[0].vars).toMatchObject({ field: "category_id", mine: "Rent", theirs: "Bills" });
    expect(t.href).toBe("/expenses?expense=e1");
  });
  it("says why a delete was skipped", () => {
    expect(moneyIssueText({ kind: "delete_skipped", details: { entity: "customer", id: "c1", label: "Karim", reason: "has_balance" } }).lines).toEqual([{ key: "sync.review.line.delete.has_balance", vars: { label: "Karim" } }]);
  });
  it("covers the payment kinds", () => {
    expect(moneyIssueText({ kind: "balance_negative", details: { customer_id: "c1", name: "Karim", balance: -60 } })).toMatchObject({ href: "/customers/c1", lines: [{ key: "sync.review.line.negative", vars: { name: "Karim", balance: -60 } }] });
    expect(moneyIssueText({ kind: "writeoff_clamped", details: { customer_id: "c1", name: "Karim", asked: 80, applied: 50 } }).lines[0]).toEqual({ key: "sync.review.line.clamped", vars: { name: "Karim", asked: 80, applied: 50 } });
    expect(moneyIssueText({ kind: "writeoff_not_needed", details: { customer_id: "c1", name: "Karim" } }).lines[0].key).toBe("sync.review.line.not_needed");
  });
  it("covers the information kinds", () => {
    expect(moneyIssueText({ kind: "customer_merged", details: { customer_id: "c1", name: "Karim" } }).lines[0]).toEqual({ key: "sync.review.line.merged", vars: { name: "Karim" } });
    expect(moneyIssueText({ kind: "customer_same_phone", details: { customer_id: "c2", name: "Karim senior", other_name: "Karim" } }).lines[0]).toEqual({ key: "sync.review.line.same_phone", vars: { name: "Karim senior", other: "Karim" } });
    expect(moneyIssueText({ kind: "category_merged", details: { name: "Rent" } }).lines[0]).toEqual({ key: "sync.review.line.category_merged", vars: { name: "Rent" } });
  });
  it("a refused operation says what was lost (the server's operation_refused kind)", () => {
    expect(moneyIssueText({ kind: "operation_refused", details: { op_kind: "customer.payment", code: "customer_not_found", error: "x", amount: 60, customer_id: "c1" } })).toMatchObject({
      key: "sync.review.kind.operation_refused",
      href: "/customers/c1",
      lines: [{ key: "sync.review.line.rejected_amount", vars: { what: "sync.review.op.payment", reason: "sync.review.reason.customer_not_found", amount: 60 } }],
    });
    expect(moneyIssueText({ kind: "operation_refused", details: { op_kind: "customer.writeoff", code: "pos_role_denied", amount: 20, name: "Karim", customer_id: "c1" } }).lines).toEqual([
      { key: "sync.review.line.rejected_for", vars: { what: "sync.review.op.writeoff", reason: "sync.review.reason.pos_role_denied", name: "Karim", amount: 20 } },
    ]);
    expect(moneyIssueText({ kind: "operation_refused", details: { op_kind: "expense.create", code: "category_not_found", amount: 12, text: "Lamp" } }).lines).toEqual([
      { key: "sync.review.line.rejected_item", vars: { what: "sync.review.op.expense", reason: "sync.review.reason.category_not_found", text: "Lamp", amount: 12 } },
    ]);
    expect(moneyIssueText({ kind: "operation_refused", details: { op_kind: "expense.update", code: "weird" } }).lines).toEqual([
      { key: "sync.review.line.rejected", vars: { what: "sync.review.op.expense", reason: "sync.review.reason.other" } },
    ]);
  });
  it("leaves a refused sale to the sales wording", () => {
    expect(rawText({ kind: "operation_refused", details: { op_kind: "sale.create" } })).toBeNull();
  });
});

describe("formatLineVars", () => {
  const f = { money: (n: number) => `${n} DA`, date: (iso: string) => iso.slice(0, 10), t: (k: string) => `<${k}>` };
  it("formats money, dates and names; empty values read as such", () => {
    expect(formatLineVars({ field: "credit_limit", kind: "money", mine: 500, theirs: null }, f)).toEqual({ field: "<sync.review.field.credit_limit>", mine: "500 DA", theirs: "<sync.review.empty_value>" });
    expect(formatLineVars({ field: "expense_date", kind: "date", mine: "2026-12-05T10:00:00Z", theirs: "2026-12-01T00:00:00Z" }, f)).toMatchObject({ mine: "2026-12-05", theirs: "2026-12-01" });
    expect(formatLineVars({ what: "sync.review.op.payment", reason: "sync.review.reason.other", amount: 60 }, f)).toEqual({ what: "<sync.review.op.payment>", reason: "<sync.review.reason.other>", amount: "60 DA" });
    expect(formatLineVars({ charged: 100, title: "Milk" }, f)).toEqual({ charged: "100 DA", title: "Milk" });
  });
});

describe("moneyIssueText — scope", () => {
  it("leaves the Stage 1 kinds to the existing wording", () => {
    expect(rawText({ kind: "price_differs", details: {} })).toBeNull();
    expect(rawText({ kind: "nonsense", details: {} })).toBeNull();
  });
});

describe("refusal reasons the server can send for a money operation", () => {
  it.each(["invalid_payload", "depends_on_rejected", "depends_on_missing", "handler_failed", "unknown_kind", "unrecordable", "id_conflict"])("words %s", (code) => {
    const t = moneyIssueText({ kind: "operation_refused", details: { op_kind: "customer.payment", code } });
    expect(t?.lines[0].vars.reason).toBe(`sync.review.reason.${code}`);
  });
});
