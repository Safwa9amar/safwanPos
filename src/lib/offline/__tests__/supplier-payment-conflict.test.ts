import { describe, expect, it } from "vitest";

import { formatSupplierLineVars, isSupplierIssue, SUPPLIER_ISSUE_KEYS, supplierIssueText } from "@/lib/offline/supplier-issue-text";

describe("a payment edit the server held", () => {
  const issue = { kind: "edit_conflict", details: { entity: "supplier_payment", entity_id: "p1", title: "Acme", fields: [{ field: "amount", base: 30, theirs: 45 }] } };
  it("is worded by this module, with no Keep mine", () => {
    expect(isSupplierIssue(issue)).toBe(true);
    const t = supplierIssueText(issue)!;
    expect(t.keepMine).toBeNull();
    expect(t.lines[0]).toEqual({ key: "sync.review.line.supplier_payment_conflict", vars: { title: "Acme", field: "sync.review.sfield.amount", kind: "money", base: 30, theirs: 45 } });
    expect(SUPPLIER_ISSUE_KEYS).toContain("sync.review.line.supplier_payment_conflict");
  });
  it("formats the believed value as money", () => {
    const t = supplierIssueText(issue)!;
    const out = formatSupplierLineVars(t.lines[0].vars, { money: (n) => "M" + n, date: (s) => s, t: (k) => k });
    expect(out).toMatchObject({ base: "M30", theirs: "M45" });
  });
});

import en from "@/locales/en/sync.json";
import fr from "@/locales/fr/sync.json";
import ar from "@/locales/ar/sync.json";

describe("every supplier review key is translated", () => {
  it("has en, fr and ar text for each key", () => {
    for (const k of SUPPLIER_ISSUE_KEYS) for (const l of [en, fr, ar]) expect((l as Record<string, string>)[k], k).toBeTruthy();
  });
});
