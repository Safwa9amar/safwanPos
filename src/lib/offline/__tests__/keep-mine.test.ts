import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { keepMine } from "@/lib/offline/keep-mine";
import { pendingOps } from "@/lib/offline/outbox";
import type { WriteCtx } from "@/lib/offline/write-ctx";

let n = 0;
let db: PosLocalDb;
const ctx = (over: Partial<WriteCtx> = {}): WriteCtx => ({ db, staffId: null, userName: "hamza", role: "owner", t: (k) => k, now: () => new Date("2026-12-06T10:00:00.000Z"), ...over });

beforeEach(async () => {
  db = new PosLocalDb(`keep-mine-${++n}`);
  await db.customers.put({ id: "c1", name: "Karim Benali", phone: null, balance: 0, credit_limit: null, updated_at: "u" });
});

describe("keepMine", () => {
  it("queues a fresh edit whose base is the server's value, and shows it", async () => {
    expect(await keepMine(ctx(), { entity: "customer", id: "c1", fields: [{ field: "name", mine: "Karim B", theirs: "Karim Benali" }] })).toEqual({ success: true });
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "customer.update", payload: { customer_id: "c1", changes: { name: "Karim B" }, base: { name: "Karim Benali" } } });
    expect((await db.customers.get("c1"))?.name).toBe("Karim B");
  });
  it("knows the other kinds", async () => {
    await keepMine(ctx(), { entity: "expense", id: "e1", fields: [{ field: "amount", mine: 7, theirs: 5 }] });
    await keepMine(ctx(), { entity: "income_category", id: "k1", fields: [{ field: "name", mine: "Gifts", theirs: "Capital" }] });
    const ops = await pendingOps(db);
    expect(ops[0]).toMatchObject({ kind: "expense.update", payload: { expense_id: "e1", changes: { amount: 7 }, base: { amount: 5 } } });
    expect(ops[1]).toMatchObject({ kind: "finance_category.update", payload: { type: "income", category_id: "k1", changes: { name: "Gifts" }, base: { name: "Capital" } } });
  });
  it("refuses a kind it does not know, and a role that may not edit finance", async () => {
    expect(await keepMine(ctx(), { entity: "sale", id: "s1", fields: [{ field: "x", mine: 1, theirs: 2 }] })).toEqual({ error: "sync.money.err.not_found" });
    expect(await keepMine(ctx({ role: "cashier" }), { entity: "expense", id: "e1", fields: [{ field: "amount", mine: 7, theirs: 5 }] })).toEqual({ error: "sync.money.err.role_denied" });
  });
});
