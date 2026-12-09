import { describe, expect, it } from "vitest";

import {
  buildCategoryCreate,
  buildCategoryDelete,
  buildCategoryUpdate,
  buildCustomerCreate,
  buildCustomerDelete,
  buildCustomerFields,
  buildCustomerUpdate,
  buildEntryCreate,
  buildEntryDelete,
  buildEntryUpdate,
  buildPayment,
  buildVoid,
  buildWriteOff,
  customerDeleteVerdict,
  keepMinePlan,
  parseEntryValues,
  writeOffVerdict,
} from "@/lib/offline/money-payloads";
import { CustomerSchema } from "@/lib/offline/money-schemas";
import type { LocalCustomer, LocalExpense } from "@/lib/offline/types";

const at = new Date("2026-12-06T10:00:00.000Z");
const karim: LocalCustomer = {
  id: "c1", name: "Karim", phone: "0550123456", email: "k@x.dz", address: null, balance: 100, credit_limit: null,
  last_reminded_at: null, blink_user_id: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z",
};
const fieldsOf = (v: Record<string, unknown>) => buildCustomerFields(CustomerSchema.parse(v));

describe("customer create / edit", () => {
  it("tidies the form values and builds the row and the operation payload", () => {
    const fields = fieldsOf({ name: " Amine ", phone: "0661000000", email: "", address: "", creditLimit: "500" });
    const { row, payload } = buildCustomerCreate("new-id", fields, at);
    expect(row).toMatchObject({ id: "new-id", name: "Amine", phone: "0661000000", email: null, credit_limit: 500, balance: 0, created_at: at.toISOString() });
    expect(payload).toEqual({ customer_id: "new-id", name: "Amine", phone: "0661000000", email: null, address: null, nif: null, nis: null, rc: null, ai: null, credit_limit: 500 });
  });
  it("an unset credit limit is left alone on an edit, an empty one means no limit", () => {
    expect("credit_limit" in fieldsOf({ name: "A" })).toBe(false);
    expect(fieldsOf({ name: "A", creditLimit: "" }).credit_limit).toBeNull();
    expect(fieldsOf({ name: "A", creditLimit: "12.345" }).credit_limit).toBe(12.35);
  });
  it("an edit sends only what changed, with what the till saw", () => {
    const next = fieldsOf({ id: "c1", name: "Karim B", phone: "0550123456", email: "k@x.dz", address: "", creditLimit: "250" });
    expect(buildCustomerUpdate(karim, next)).toEqual({ payload: { customer_id: "c1", changes: { name: "Karim B", credit_limit: 250 }, base: { name: "Karim", credit_limit: null } } });
  });
  it("an edit that changes nothing builds nothing", () => {
    expect(buildCustomerUpdate(karim, fieldsOf({ id: "c1", name: "Karim", phone: "0550123456", email: "k@x.dz", address: "" }))).toBeNull();
  });
});

describe("payments, write-offs, voids", () => {
  it("a payment lowers the balance by its amount and carries its own id", () => {
    const { row, payload, delta } = buildPayment({ id: "p1", customerId: "c1", amount: 60.004, notes: " cash ", userName: "Amine", when: at });
    expect(row).toMatchObject({ id: "p1", kind: "payment", amount: 60, notes: "cash", recorded_by: "Amine", payment_date: at.toISOString(), voided_at: null });
    expect(payload).toEqual({ payment_id: "p1", customer_id: "c1", amount: 60, notes: "cash" });
    expect(delta).toBe(-60);
  });
  it("a write-off keeps its reason as the note", () => {
    const { row, payload, delta } = buildWriteOff({ id: "w1", customerId: "c1", amount: 40, reason: "lost", userName: "hamza", when: at });
    expect(row).toMatchObject({ kind: "write_off", notes: "lost", amount: 40 });
    expect(payload).toEqual({ payment_id: "w1", customer_id: "c1", amount: 40, reason: "lost" });
    expect(delta).toBe(-40);
  });
  it("a write-off above the balance is refused", () => {
    expect(writeOffVerdict(100, 150)).toEqual({ ok: false, owed: 100 });
    expect(writeOffVerdict(100, 100)).toEqual({ ok: true });
    expect(writeOffVerdict(100.001, 100)).toEqual({ ok: true });
  });
  it("a void strikes the entry and gives the amount back", () => {
    const v = buildVoid({ paymentId: "p1", amount: 60, reason: "typo", userName: "hamza", when: at });
    expect(v.patch).toEqual({ voided_at: at.toISOString(), void_reason: "typo", voided_by: "hamza" });
    expect(v.payload).toEqual({ payment_id: "p1", reason: "typo" });
    expect(v.delta).toBe(60);
  });
});

describe("customer delete", () => {
  it("is refused while the customer owes money or has history", () => {
    expect(customerDeleteVerdict(100, 0)).toBe("has_balance");
    expect(customerDeleteVerdict(0, 2)).toBe("has_history");
    expect(customerDeleteVerdict(0.001, 0)).toBeNull();
  });
  it("carries what the till saw", () => {
    expect(buildCustomerDelete(karim)).toEqual({ customer_id: "c1", base: { name: "Karim", phone: "0550123456", email: "k@x.dz", address: null, credit_limit: null } });
  });
});

describe("expense / income entries", () => {
  const known = [{ name: "Hamza", putIn: 0, takenOut: 0 }];
  const values = { description: "Lamp", amount: "12.5", expenseDate: "2026-12-05T00:00:00.000Z", categoryId: "k1", personName: " hamza " };
  it("parses the form values of either ledger into one shape", () => {
    const e = parseEntryValues("expense", values);
    expect(e.ok && e.v).toMatchObject({ text: "Lamp", amount: 12.5, categoryId: "k1" });
    const i = parseEntryValues("income", { details: "Top-up", amount: "500", entryDate: "2026-12-05", categoryId: "k2", personName: "Amine" });
    expect(i.ok && i.v).toMatchObject({ text: "Top-up", amount: 500 });
    expect(parseEntryValues("expense", { ...values, amount: "-1" }).ok).toBe(false);
  });
  it("creates an expense filed under the spelling already used for the person", () => {
    const parsed = parseEntryValues("expense", values);
    if (!parsed.ok) throw new Error("parse");
    const { row, payload } = buildEntryCreate("expense", "e9", parsed.v, known, { staffId: "staff-a", when: at });
    expect(row).toMatchObject({ id: "e9", description: "Lamp", amount: 12.5, person_name: "Hamza", staff_id: "staff-a", expense_date: "2026-12-05T00:00:00.000Z", created_at: at.toISOString() });
    expect(payload).toEqual({ expense_id: "e9", description: "Lamp", amount: 12.5, expense_date: "2026-12-05T00:00:00.000Z", category_id: "k1", person_name: "Hamza" });
  });
  it("creates income with its own field names", () => {
    const parsed = parseEntryValues("income", { details: "Top-up", amount: "500", entryDate: "2026-12-05T00:00:00.000Z", categoryId: "k2", personName: "Amine" });
    if (!parsed.ok) throw new Error("parse");
    const { row, payload } = buildEntryCreate("income", "i9", parsed.v, [], { staffId: null, when: at });
    expect(row).toMatchObject({ details: "Top-up", category_id: "k2", entry_date: "2026-12-05T00:00:00.000Z" });
    expect(payload).toEqual({ income_id: "i9", details: "Top-up", amount: 500, entry_date: "2026-12-05T00:00:00.000Z", category_id: "k2", person_name: "Amine" });
  });
  const old: LocalExpense = { id: "e0", category_id: "k1", description: "Old", amount: 5, expense_date: "2026-11-01T00:00:00.000Z", person_name: "Hamza", staff_id: null, created_at: "c", updated_at: "u" };
  const edit = (over: Record<string, unknown>) => {
    const parsed = parseEntryValues("expense", { id: "e0", description: "Old", amount: "5", expenseDate: "2026-11-01T00:00:00.000Z", categoryId: "k1", personName: "Hamza", ...over });
    if (!parsed.ok) throw new Error("parse");
    return buildEntryUpdate("expense", old as unknown as Record<string, unknown>, parsed.v, known);
  };
  it("an edit sends only what changed, with what the till saw; no change, nothing", () => {
    expect(edit({})).toBeNull();
    expect(edit({ amount: "7" })).toEqual({ payload: { expense_id: "e0", changes: { amount: 7 }, base: { amount: 5 } } });
  });
  it("compares dates by instant, not by spelling", () => {
    expect(edit({ expenseDate: "2026-11-01T01:00:00+01:00" })).toBeNull();
  });
  it("a delete carries what the till saw", () => {
    expect(buildEntryDelete("expense", old as unknown as Record<string, unknown>)).toEqual({
      expense_id: "e0",
      base: { description: "Old", amount: 5, expense_date: "2026-11-01T00:00:00.000Z", category_id: "k1", person_name: "Hamza" },
    });
  });
});

describe("categories", () => {
  it("create, rename and delete payloads", () => {
    const c = buildCategoryCreate("income", "k9", "Gifts", at);
    expect(c.row).toEqual({ id: "k9", name: "Gifts", created_at: at.toISOString(), updated_at: at.toISOString() });
    expect(c.payload).toEqual({ type: "income", category_id: "k9", name: "Gifts" });
    expect(buildCategoryUpdate("expense", { id: "k1", name: "Rent", created_at: "c", updated_at: "u" }, "Premises")).toEqual({
      payload: { type: "expense", category_id: "k1", changes: { name: "Premises" }, base: { name: "Rent" } },
    });
    expect(buildCategoryUpdate("expense", { id: "k1", name: "Rent", created_at: "c", updated_at: "u" }, "Rent")).toBeNull();
    expect(buildCategoryDelete("income", { id: "k2", name: "Capital", created_at: "c", updated_at: "u" })).toEqual({ type: "income", category_id: "k2", base: { name: "Capital" } });
  });
});

describe("keepMinePlan", () => {
  it("re-sends my value with the server's value as the base", () => {
    expect(keepMinePlan({ entity: "customer", id: "c1", fields: [{ field: "name", mine: "Karim B", theirs: "Karim Benali" }] })).toEqual({
      kind: "customer.update", table: "customers", anyRole: true,
      payload: { customer_id: "c1", changes: { name: "Karim B" }, base: { name: "Karim Benali" } },
    });
    expect(keepMinePlan({ entity: "expense", id: "e1", fields: [{ field: "amount", mine: 7, theirs: 5 }] })).toMatchObject({ kind: "expense.update", table: "expenses", payload: { expense_id: "e1" } });
    expect(keepMinePlan({ entity: "income_category", id: "k1", fields: [{ field: "name", mine: "Gifts", theirs: "Capital" }] })).toMatchObject({
      kind: "finance_category.update", table: "incomeCategories", payload: { type: "income", category_id: "k1", changes: { name: "Gifts" }, base: { name: "Capital" } },
    });
  });
  it("is null for a record kind it does not know", () => {
    expect(keepMinePlan({ entity: "sale", id: "s1", fields: [{ field: "x", mine: 1, theirs: 2 }] })).toBeNull();
  });
});
