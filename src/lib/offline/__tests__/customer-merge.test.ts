import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { addPayment, upsertCustomer } from "@/lib/offline/customer-writes";
import { customerAliasOf, mergeCustomers } from "@/lib/offline/customer-merge";
import { PosLocalDb } from "@/lib/offline/db";
import { reapplyPending } from "@/lib/offline/effects";
import { applyResultsDetailed, pendingOps } from "@/lib/offline/outbox";
import type { WriteCtx } from "@/lib/offline/write-ctx";

let n = 0;
let db: PosLocalDb;
const at = new Date("2026-12-06T10:00:00.000Z");
const ctx = (): WriteCtx => ({ db, staffId: null, userName: "hamza", role: "owner", t: (k) => k, now: () => at });
const survivor = { id: "real", name: "Amine", phone: "0661", email: null, address: null, balance: 50, credit_limit: null, last_reminded_at: null, blink_user_id: null, created_at: "x", updated_at: "x" };

beforeEach(() => {
  db = new PosLocalDb(`customer-merge-${++n}`);
});

describe("a customer the server merged into an existing one", () => {
  it("moves the payments, the waiting operations and their saved effect to the survivor, and remembers the alias", async () => {
    await upsertCustomer(ctx(), { name: "Amine" });
    const mine = (await db.customers.toArray())[0];
    await addPayment(ctx(), { customerId: mine.id, amount: "20" });
    const [create, pay] = await pendingOps(db);
    // the server answers the create with the survivor's id
    await applyResultsDetailed(db, [{ op_id: create.opId, status: "applied", duplicate: false, result: { customer_id: "real", client_id: mine.id } }]);
    await db.customers.put(survivor);

    const survivors = await mergeCustomers(db, [{ id: mine.id, server_id: "real" }]);
    expect(survivors).toEqual(["real"]);
    expect(await db.customers.get(mine.id)).toBeUndefined();
    expect((await db.customerPayments.toArray())[0].customer_id).toBe("real");
    expect((await db.outbox.get(pay.opId))?.payload).toMatchObject({ customer_id: "real" });
    expect(await customerAliasOf(db, mine.id)).toBe("real");

    await reapplyPending(db, { products: new Set(), customers: new Set(["real"]) });
    expect((await db.customers.get("real"))?.balance).toBe(30); // 50 − the waiting 20
  });
  it("does nothing for an id that did not change", async () => {
    expect(await mergeCustomers(db, [{ id: "a", server_id: "a" }])).toEqual([]);
  });
});
