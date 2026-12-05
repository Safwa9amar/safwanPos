import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { reapplyPending, undoRefused } from "@/lib/offline/effects";
import { deleteCategory, deleteEntry, upsertCategory, upsertEntry } from "@/lib/offline/finance-writes";
import { applyResultsDetailed, pendingOps } from "@/lib/offline/outbox";
import type { WriteCtx } from "@/lib/offline/write-ctx";

let n = 0;
let db: PosLocalDb;
const at = new Date("2026-12-06T10:00:00.000Z");
const ctx = (over: Partial<WriteCtx> = {}): WriteCtx => ({ db, staffId: null, userName: "hamza", role: "owner", t: (k) => k, now: () => at, ...over });
const cat = (id: string, name: string) => ({ id, name, created_at: "c", updated_at: "u" });

beforeEach(async () => {
  db = new PosLocalDb(`finance-writes-${++n}`);
  await db.expenseCategories.put(cat("k1", "Rent"));
  await db.incomeCategories.put(cat("k2", "Capital"));
  await db.expenses.put({ id: "e0", category_id: "k1", description: "Old", amount: 5, expense_date: "2026-11-01T00:00:00.000Z", person_name: "Hamza", staff_id: null, created_at: "c", updated_at: "u" });
});

describe("entries", () => {
  it("creates an expense under its own id, filed under the spelling already used for that person", async () => {
    expect(await upsertEntry(ctx({ staffId: "staff-a" }), "expense", { description: "Lamp", amount: "12.5", expenseDate: "2026-12-05T00:00:00.000Z", categoryId: "k1", personName: " hamza " })).toEqual({ success: true });
    const row = (await db.expenses.toArray()).find((e) => e.description === "Lamp")!;
    expect(row).toMatchObject({ amount: 12.5, person_name: "Hamza", staff_id: "staff-a", expense_date: "2026-12-05T00:00:00.000Z" });
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "expense.create", staffId: "staff-a" });
    expect(op.payload).toEqual({ expense_id: row.id, description: "Lamp", amount: 12.5, expense_date: "2026-12-05T00:00:00.000Z", category_id: "k1", person_name: "Hamza" });
  });
  it("creates income with its own field names", async () => {
    await upsertEntry(ctx(), "income", { details: "Top-up", amount: "500", entryDate: "2026-12-05T00:00:00.000Z", categoryId: "k2", personName: "Amine" });
    const row = (await db.income.toArray())[0];
    expect(row).toMatchObject({ details: "Top-up", amount: 500, category_id: "k2" });
    expect((await pendingOps(db))[0].payload).toEqual({ income_id: row.id, details: "Top-up", amount: 500, entry_date: "2026-12-05T00:00:00.000Z", category_id: "k2", person_name: "Amine" });
  });
  it("refuses a category this PC does not have, and a cashier", async () => {
    const values = { description: "Lamp", amount: "1", expenseDate: "2026-12-05", categoryId: "nope", personName: "Hamza" };
    expect(await upsertEntry(ctx(), "expense", values)).toEqual({ errors: { categoryId: ["sync.money.err.category_not_found"] } });
    expect(await upsertEntry(ctx({ role: "cashier" }), "expense", { ...values, categoryId: "k1" })).toEqual({ error: "sync.money.err.role_denied" });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("an edit sends only what changed, with what the till saw; no change, no operation", async () => {
    const same = { id: "e0", description: "Old", amount: "5", expenseDate: "2026-11-01T00:00:00.000Z", categoryId: "k1", personName: "Hamza" };
    await upsertEntry(ctx(), "expense", same);
    expect(await pendingOps(db)).toEqual([]);
    await upsertEntry(ctx(), "expense", { ...same, amount: "7" });
    const [op] = await pendingOps(db);
    expect(op.payload).toEqual({ expense_id: "e0", changes: { amount: 7 }, base: { amount: 5 } });
    expect((await db.expenses.get("e0"))?.amount).toBe(7);
  });
  it("deleting an expense is for the owner or a manager; the delete carries what the till saw", async () => {
    expect(await deleteEntry(ctx({ role: "repair" }), "expense", "e0")).toEqual({ error: "sync.money.err.role_denied" });
    expect(await deleteEntry(ctx({ role: "manager" }), "expense", "e0")).toEqual({ success: true });
    expect(await db.expenses.get("e0")).toBeUndefined();
    expect((await pendingOps(db))[0]).toMatchObject({
      kind: "expense.delete",
      payload: { expense_id: "e0", base: { description: "Old", amount: 5, expense_date: "2026-11-01T00:00:00.000Z", category_id: "k1", person_name: "Hamza" } },
    });
  });
});

describe("categories", () => {
  it("creates a category under its own id and queues it", async () => {
    expect(await upsertCategory(ctx(), "income", { name: " Gifts " })).toEqual({ success: true });
    const row = (await db.incomeCategories.toArray()).find((c) => c.name === "Gifts")!;
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "finance_category.create", payload: { type: "income", category_id: row.id, name: "Gifts" } });
  });
  it("refuses a name that exists in the same list", async () => {
    expect(await upsertCategory(ctx(), "expense", { name: "Rent" })).toEqual({ errors: { name: ["sync.money.err.category_duplicate"] } });
    expect(await upsertCategory(ctx(), "income", { name: "Rent" })).toEqual({ success: true });
  });
  it("renames with what the till saw", async () => {
    await upsertCategory(ctx(), "expense", { id: "k1", name: "Premises" });
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "finance_category.update", payload: { type: "expense", category_id: "k1", changes: { name: "Premises" }, base: { name: "Rent" } } });
    expect((await db.expenseCategories.get("k1"))?.name).toBe("Premises");
  });
  it("cannot delete a category that is in use; deletes one that is not", async () => {
    expect(await deleteCategory(ctx(), "expense", "k1")).toEqual({ error: "sync.money.err.category_in_use" });
    expect(await deleteCategory(ctx(), "income", "k2")).toEqual({ success: true });
    expect(await db.incomeCategories.get("k2")).toBeUndefined();
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "finance_category.delete", payload: { type: "income", category_id: "k2", base: { name: "Capital" } } });
  });
});

describe("effects", () => {
  it("a waiting edit survives a pull of that expense, a refused one is undone", async () => {
    await upsertEntry(ctx(), "expense", { id: "e0", description: "Old", amount: "7", expenseDate: "2026-11-01T00:00:00.000Z", categoryId: "k1", personName: "Hamza" });
    await db.expenses.update("e0", { amount: 5 }); // the server's value
    await reapplyPending(db, { products: new Set(), customers: new Set(), expenses: new Set(["e0"]) });
    expect((await db.expenses.get("e0"))?.amount).toBe(7);
    const [op] = await pendingOps(db);
    const { rejected } = await applyResultsDetailed(db, [{ op_id: op.opId, status: "rejected", duplicate: false, code: "x", error: "x" }]);
    await undoRefused(db, rejected);
    expect((await db.expenses.get("e0"))?.amount).toBe(5);
  });
  it("a refused delete brings the expense back; a refused create removes it", async () => {
    await deleteEntry(ctx(), "expense", "e0");
    await upsertCategory(ctx(), "income", { name: "Gifts" });
    const ops = await pendingOps(db);
    const { rejected } = await applyResultsDetailed(db, ops.map((o) => ({ op_id: o.opId, status: "rejected" as const, duplicate: false, code: "x", error: "x" })));
    await undoRefused(db, rejected);
    expect(await db.expenses.get("e0")).toBeTruthy();
    expect((await db.incomeCategories.toArray()).map((c) => c.name)).toEqual(["Capital"]);
  });
});
