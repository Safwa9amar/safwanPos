import { roundMoney } from "@/lib/money";
import { CategorySchema, CustomerSchema, ExpenseSchema, IncomeEntrySchema } from "@/lib/offline/money-schemas";
import type { LocalCustomer, LocalCustomerPayment, LocalExpense, LocalFinanceCategory, LocalIncome } from "@/lib/offline/types";
import { blank } from "@/lib/offline/write-ctx";
import { canonicalPersonName, type PersonTotals } from "@/lib/people";
import type { z } from "zod";

/*
 * Pure builders for the Stage 2 operations: given what the cashier typed and what the till has, they
 * return the local row, the operation payload and the balance change. No database, no clock, no ids
 * (the caller passes them), so each rule is tested on its own. The write functions (plan Tasks 8 and 9)
 * wrap these with `enqueue`.
 */

type Scalar = string | number | null;

// ─── Customers ──────────────────────────────────────────────────────────

/** The columns of the customer form, tidied. A missing credit limit stays out (an edit leaves it alone). */
export function buildCustomerFields(data: Omit<z.infer<typeof CustomerSchema>, "id">): Record<string, Scalar> {
  const fields: Record<string, Scalar> = {
    name: data.name.trim(),
    phone: blank(data.phone),
    email: blank(data.email),
    address: blank(data.address),
  };
  // The legal ids: a caller that does not speak about them (a quick create) leaves them alone on an edit.
  for (const k of ["nif", "nis", "rc", "ai"] as const) if (data[k] !== undefined) fields[k] = blank(data[k]);
  // undefined → leave the limit alone; null → no limit; number → set (rounded).
  if (data.creditLimit !== undefined) fields.credit_limit = typeof data.creditLimit === "number" ? roundMoney(data.creditLimit) : null;
  return fields;
}

export function buildCustomerCreate(id: string, fields: Record<string, Scalar>, when: Date) {
  const iso = when.toISOString();
  const row: LocalCustomer = {
    id,
    name: fields.name as string,
    phone: fields.phone as string | null,
    email: fields.email as string | null,
    address: fields.address as string | null,
    nif: (fields.nif as string | null | undefined) ?? null,
    nis: (fields.nis as string | null | undefined) ?? null,
    rc: (fields.rc as string | null | undefined) ?? null,
    ai: (fields.ai as string | null | undefined) ?? null,
    balance: 0,
    credit_limit: (fields.credit_limit as number | null | undefined) ?? null,
    last_reminded_at: null,
    blink_user_id: null,
    created_at: iso,
    updated_at: iso,
  };
  return { row, payload: { customer_id: id, name: row.name, phone: row.phone, email: row.email, address: row.address, nif: row.nif, nis: row.nis, rc: row.rc, ai: row.ai, credit_limit: row.credit_limit } };
}

/** Field-by-field edit: only what changed, plus what the till saw (`base`). Null when nothing changed. */
export function buildCustomerUpdate(current: LocalCustomer, fields: Record<string, Scalar>) {
  const changes: Record<string, Scalar> = {};
  const base: Record<string, Scalar> = {};
  for (const [key, next] of Object.entries(fields)) {
    const prev = ((current as unknown as Record<string, Scalar | undefined>)[key] ?? null) as Scalar;
    if (next !== prev) {
      changes[key] = next;
      base[key] = prev;
    }
  }
  return Object.keys(changes).length === 0 ? null : { payload: { customer_id: current.id, changes, base } };
}

interface PaymentInput {
  id: string;
  customerId: string;
  userName: string;
  when: Date;
}

function paymentRow(i: PaymentInput, kind: "payment" | "write_off", amount: number, notes: string | null): LocalCustomerPayment {
  const iso = i.when.toISOString();
  return { id: i.id, customer_id: i.customerId, amount, payment_date: iso, notes, kind, voided_at: null, void_reason: null, recorded_by: i.userName, voided_by: null, updated_at: iso };
}

/** Money received. `delta` is what to add to the local balance. */
export function buildPayment(i: PaymentInput & { amount: number; notes?: string | null }) {
  const amount = roundMoney(i.amount);
  const row = paymentRow(i, "payment", amount, blank(i.notes));
  return { row, payload: { payment_id: i.id, customer_id: i.customerId, amount, notes: row.notes }, delta: -amount };
}

export function buildWriteOff(i: PaymentInput & { amount: number; reason: string }) {
  const amount = roundMoney(i.amount);
  return { row: paymentRow(i, "write_off", amount, i.reason), payload: { payment_id: i.id, customer_id: i.customerId, amount, reason: i.reason }, delta: -amount };
}

/** A write-off is never more than what the customer owes (the server clamps again). */
export function writeOffVerdict(balance: number, amount: number): { ok: true } | { ok: false; owed: number } {
  const owed = roundMoney(balance);
  return roundMoney(amount) > owed ? { ok: false, owed } : { ok: true };
}

export function buildVoid(i: { paymentId: string; amount: number; reason: string; userName: string; when: Date }) {
  return {
    patch: { voided_at: i.when.toISOString(), void_reason: i.reason, voided_by: i.userName },
    payload: { payment_id: i.paymentId, reason: i.reason },
    delta: roundMoney(i.amount),
  };
}

/** Same rules as the server: no balance, no sales, no repairs. `history` is the count of those rows. */
export function customerDeleteVerdict(balance: number, history: number): "has_balance" | "has_history" | null {
  if (roundMoney(balance) !== 0) return "has_balance";
  return history > 0 ? "has_history" : null;
}

export function buildCustomerDelete(c: LocalCustomer) {
  return { customer_id: c.id, base: { name: c.name, phone: c.phone, email: c.email ?? null, address: c.address ?? null, credit_limit: c.credit_limit } };
}

// ─── Expenses and income ────────────────────────────────────────────────

export type FinanceType = "expense" | "income";

/** Expenses and other income are one shape with different names. */
export const FINANCE_CFG = {
  expense: { table: "expenses", categories: "expenseCategories", idKey: "expense_id", textKey: "description", dateKey: "expense_date" },
  income: { table: "income", categories: "incomeCategories", idKey: "income_id", textKey: "details", dateKey: "entry_date" },
} as const;

export interface EntryFields {
  text: string;
  amount: number;
  date: Date;
  categoryId: string;
  personName: string;
  id?: string;
}
type ParsedEntry = { ok: true; v: EntryFields } | { ok: false; errors: Record<string, string[] | undefined> };

export function parseEntryValues(type: FinanceType, values: Record<string, unknown>): ParsedEntry {
  if (type === "expense") {
    const r = ExpenseSchema.safeParse(values);
    return r.success
      ? { ok: true, v: { id: r.data.id, text: r.data.description, amount: r.data.amount, date: r.data.expenseDate, categoryId: r.data.categoryId, personName: r.data.personName } }
      : { ok: false, errors: r.error.flatten().fieldErrors };
  }
  const r = IncomeEntrySchema.safeParse(values);
  return r.success
    ? { ok: true, v: { id: r.data.id, text: r.data.details, amount: r.data.amount, date: r.data.entryDate, categoryId: r.data.categoryId, personName: r.data.personName } }
    : { ok: false, errors: r.error.flatten().fieldErrors };
}

/** The columns an entry form sets, with the person filed under the spelling already in use. */
function entryColumns(type: FinanceType, v: EntryFields, people: PersonTotals[]): Record<string, string | number> {
  const cfg = FINANCE_CFG[type];
  return {
    [cfg.textKey]: v.text,
    amount: roundMoney(v.amount),
    [cfg.dateKey]: v.date.toISOString(),
    category_id: v.categoryId,
    person_name: canonicalPersonName(people, v.personName),
  };
}

export function buildEntryCreate(type: FinanceType, id: string, v: EntryFields, people: PersonTotals[], o: { staffId: string | null; when: Date }) {
  const next = entryColumns(type, v, people);
  const iso = o.when.toISOString();
  const row = { id, ...next, staff_id: o.staffId, created_at: iso, updated_at: iso } as unknown as LocalExpense | LocalIncome;
  return { row, payload: { [FINANCE_CFG[type].idKey]: id, ...next } };
}

/** Field-by-field edit of an entry the till already has. Null when nothing changed. */
export function buildEntryUpdate(type: FinanceType, current: Record<string, unknown>, v: EntryFields, people: PersonTotals[]) {
  const cfg = FINANCE_CFG[type];
  const changes: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entryColumns(type, v, people))) {
    const prev = current[key];
    const same =
      key === "amount"
        ? roundMoney(Number(prev)) === value
        : key === cfg.dateKey
          ? Date.parse(String(prev)) === Date.parse(String(value))
          : String(prev ?? "").trim() === String(value).trim();
    if (!same) {
      changes[key] = value;
      base[key] = prev ?? null;
    }
  }
  return Object.keys(changes).length === 0 ? null : { payload: { [cfg.idKey]: v.id, changes, base } };
}

export function buildEntryDelete(type: FinanceType, current: Record<string, unknown>) {
  const cfg = FINANCE_CFG[type];
  return {
    [cfg.idKey]: current.id,
    base: { [cfg.textKey]: current[cfg.textKey], amount: current.amount, [cfg.dateKey]: current[cfg.dateKey], category_id: current.category_id, person_name: current.person_name },
  };
}

// ─── Categories ─────────────────────────────────────────────────────────

export function parseCategoryValues(values: Record<string, unknown>) {
  return CategorySchema.safeParse(values);
}

export function buildCategoryCreate(type: FinanceType, id: string, name: string, when: Date) {
  const iso = when.toISOString();
  const row: LocalFinanceCategory = { id, name, created_at: iso, updated_at: iso };
  return { row, payload: { type, category_id: id, name } };
}

export function buildCategoryUpdate(type: FinanceType, current: LocalFinanceCategory, name: string) {
  if (current.name === name) return null;
  return { payload: { type, category_id: current.id, changes: { name }, base: { name: current.name } } };
}

export function buildCategoryDelete(type: FinanceType, current: LocalFinanceCategory) {
  return { type, category_id: current.id, base: { name: current.name } };
}

// ─── "Keep mine" (plan Task 15) ─────────────────────────────────────────

export interface KeepMineInput {
  entity: string;
  id: string;
  fields: { field: string; mine: unknown; theirs: unknown }[];
}
export type KeepMineTable = "customers" | "expenses" | "income" | "expenseCategories" | "incomeCategories";

const KEEP_KINDS: Record<string, { kind: string; idKey?: string; type?: FinanceType; table: KeepMineTable; anyRole?: boolean }> = {
  customer: { kind: "customer.update", idKey: "customer_id", table: "customers", anyRole: true },
  expense: { kind: "expense.update", idKey: "expense_id", table: "expenses" },
  income: { kind: "income.update", idKey: "income_id", table: "income" },
  expense_category: { kind: "finance_category.update", type: "expense", table: "expenseCategories" },
  income_category: { kind: "finance_category.update", type: "income", table: "incomeCategories" },
};

/**
 * The fresh edit "Keep mine" queues after a clash: my value, with the server's value as the base so
 * it applies. Null for a record kind it does not know. The caller checks the role (`anyRole`).
 */
export function keepMinePlan(keep: KeepMineInput) {
  const spec = KEEP_KINDS[keep.entity];
  if (!spec) return null;
  const changes: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};
  for (const f of keep.fields) {
    changes[f.field] = f.mine;
    base[f.field] = f.theirs;
  }
  const payload = spec.type ? { type: spec.type, category_id: keep.id, changes, base } : { [spec.idKey as string]: keep.id, changes, base };
  return { kind: spec.kind, table: spec.table, anyRole: spec.anyRole ?? false, payload };
}
