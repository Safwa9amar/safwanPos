# Blink POS Offline — Stage 1B (Review List, This Till's Sales, Cancel Offline) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner sees and clears the sales the server flagged; the cashier sees this till's recent sales with their sync state, with or without internet, can reprint them, and an owner or manager can cancel one offline.

**Architecture:** Flags already land in `pos_sync_issues` (Stage 1A). This plan adds two endpoints and a page to list and resolve them, a sidebar counter, a `sale.cancel` operation that reuses `pos_cancel_sale`, and a "This till's sales" sheet on the till that reads the local `sales` table joined with the outbox.

**Tech Stack:** as Stage 1A.

**Depends on:** Stage 1A merged in both worktrees (`sale.create`, local `sales` table, per-operation staff).

**Spec:** `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md` §5, §8.

---

## Scope

In: review list (list, plain-words cards, "Mark as checked", link to the sale), sidebar counter, this-till sales sheet (waiting / sent / to review / refused marks, reprint), offline cancel for sales made on this till.

Out:
- "Keep mine / keep theirs" on edit conflicts: there are no offline edits before Stages 2–3.
- The sales history page (`/reports/history`) stays online-only; it already lists synced offline sales. Cancelling from it keeps using the existing online action.
- Cancelling offline a sale made on **another** till: this till has no copy of it.

## Ground rules

As Stage 1A (worktrees, no push/deploy/cloud DDL, three languages, commit per task with the trailer, dummy env for server tests). **This plan has no migration.**

## File map

**SERVER**
| File | Responsibility |
|---|---|
| `src/lib/pos-sync-issues.ts` (+ test) | Who may see which issue; row → API shape |
| `src/validators/pos-sync.ts`, `src/routes/pos/sync/index.ts` | `GET /issues`, `POST /issues/{id}/resolve` |
| `src/routes/pos/nav.ts`, `src/validators/pos-nav.ts` | `counts.sync_review` |
| `src/lib/pos-sync-sales.ts` (+ test), `src/lib/pos-sync-handlers.ts` | `sale.cancel` |

**POS**
| File | Responsibility |
|---|---|
| `src/lib/offline/types.ts` | `LocalSale` gains `stockChanges`, `debt`, `cancellation` |
| `src/lib/offline/record-sale.ts` | Stores them |
| `src/lib/offline/cancel-sale.ts` (+ test) | Cancel locally + queue `sale.cancel` |
| `src/lib/offline/till-sales.ts` (+ test) | Local sales joined with their sync state |
| `src/components/pos/till-sales-sheet.tsx` | The sheet |
| `src/components/pos/pos-page-client.tsx` | Button that opens it |
| `src/app/settings/sync/review/page.tsx`, `actions.ts`, `src/components/sync/review-list.tsx`, `src/lib/sync-issue-text.ts` (+ test) | Review list |
| `src/lib/nav-model.ts`, `src/components/shell/use-nav-status.ts`, `src/middleware.ts`, locales | Navigation, counter, texts |

---

## Task 1: Issues API (SERVER, test first)

**Files:**
- Create: `src/lib/pos-sync-issues.ts`, `src/lib/pos-sync-issues.test.ts`
- Modify: `src/validators/pos-sync.ts`, `src/routes/pos/sync/index.ts`

- [ ] **Step 1: Failing tests** — `src/lib/pos-sync-issues.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toSyncIssue } from "./pos-sync-issues";

describe("pos-sync-issues", () => {
  it("shapes a row for the review list, with the till's name and who made the sale", () => {
    const issue = toSyncIssue({
      id: "i1", kind: "price_differs", severity: "review", details: { receipt_no: "2-000481", sale_id: "s1" },
      created_at: "2026-12-06T10:00:00Z", resolved_at: null,
      device: { name: "Counter 2", code: 2 },
      op: { occurred_at: "2026-12-06T09:00:00Z", staff: { name: "Amine" } },
    });
    assert.deepEqual(issue, {
      id: "i1", kind: "price_differs", severity: "review", details: { receipt_no: "2-000481", sale_id: "s1" },
      created_at: "2026-12-06T10:00:00Z", resolved_at: null,
      till_name: "Counter 2", occurred_at: "2026-12-06T09:00:00Z", staff_name: "Amine",
    });
  });
  it("copes with a retired till, a deleted staff member and odd details", () => {
    const issue = toSyncIssue({ id: "i2", kind: "late_offline", severity: "review", details: null, created_at: "c", resolved_at: "r", device: null, op: null });
    assert.deepEqual([issue.till_name, issue.occurred_at, issue.staff_name, issue.details], [null, null, null, {}]);
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync-issues.test.ts`.

- [ ] **Step 3: Implement** — `src/lib/pos-sync-issues.ts`

```ts
// Blink POS offline sync — the owner's review list (pos_sync_issues). Pure shaping; routes in routes/pos/sync.

export const ISSUE_SELECT =
  "id, kind, severity, details, created_at, resolved_at, device:pos_devices(name, code), op:pos_sync_ops(occurred_at, staff:pos_staff(name))";

/** A pos_sync_issues row (ISSUE_SELECT) as the POS shows it. `details` depends on `kind` (src/lib/pos-sync-sales.ts). */
export function toSyncIssue(row: any) {
  return {
    id: row.id as string,
    kind: row.kind as string,
    severity: row.severity as "info" | "review" | "rejected",
    details: (row.details && typeof row.details === "object" ? row.details : {}) as Record<string, unknown>,
    created_at: row.created_at as string,
    resolved_at: (row.resolved_at as string | null) ?? null,
    till_name: (row.device?.name as string | undefined) ?? null,
    occurred_at: (row.op?.occurred_at as string | undefined) ?? null,
    staff_name: (row.op?.staff?.name as string | undefined) ?? null,
  };
}
```

- [ ] **Step 4: Validators** — append to `src/validators/pos-sync.ts`:

```ts
export const PosSyncIssue = z
  .object({
    id: z.string().uuid(),
    kind: z.string().openapi({ description: "price_differs | product_deleted | credit_limit_passed | customer_missing | receipt_renumbered | late_offline" }),
    severity: z.enum(["info", "review", "rejected"]),
    details: z.record(z.string(), z.unknown()),
    created_at: z.string(),
    resolved_at: z.string().nullable(),
    till_name: z.string().nullable(),
    occurred_at: z.string().nullable().openapi({ description: "When the flagged thing happened on the till" }),
    staff_name: z.string().nullable().openapi({ description: "Who did it; null = the owner, or a staff member deleted since" }),
  })
  .openapi("PosSyncIssue");

export const posSyncIssuesQuery = z.object({
  status: z.enum(["open", "resolved"]).default("open"),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const PosSyncIssuesResponse = z.object({ issues: z.array(PosSyncIssue), open_count: z.number().int() }).openapi("PosSyncIssuesResponse");
```

- [ ] **Step 5: Routes** — in `src/routes/pos/sync/index.ts`, before `export default app;` (add `OkSchema` to the `openapi` import and the new names to the validators import, plus `import { ISSUE_SELECT, toSyncIssue } from "../../../lib/pos-sync-issues";`):

```ts
// ─── GET /pos/sync/issues — the owner's review list ─────────────────
app.openapi(
  createRoute({
    method: "get",
    path: "/issues",
    operationId: "posSyncIssues",
    tags: ["pos"],
    security: bearer,
    middleware: [requirePosRole("manager")] as const,
    request: { query: posSyncIssuesQuery },
    responses: { 200: json(PosSyncIssuesResponse), 401: errorResponses[401], 403: errorResponses[403] },
  }),
  async (c) => {
    const { storeId } = getPos(c);
    const { status, limit } = c.req.valid("query");
    let q = supabaseAdmin.from("pos_sync_issues").select(ISSUE_SELECT).eq("store_id", storeId);
    q = status === "open" ? q.is("resolved_at", null) : q.not("resolved_at", "is", null);
    const [{ data }, open] = await Promise.all([
      q.order("created_at", { ascending: false }).limit(limit),
      supabaseAdmin.from("pos_sync_issues").select("id", { count: "exact", head: true }).eq("store_id", storeId).is("resolved_at", null).neq("severity", "info"),
    ]);
    return c.json({ issues: (data ?? []).map(toSyncIssue), open_count: open.count ?? 0 }, 200);
  }
);

// ─── POST /pos/sync/issues/{id}/resolve — "I have checked this" ─────
app.openapi(
  createRoute({
    method: "post",
    path: "/issues/{id}/resolve",
    operationId: "posSyncIssueResolve",
    tags: ["pos"],
    security: bearer,
    middleware: [requirePosRole("manager")] as const,
    request: { params: IdParam },
    responses: { 200: json(OkSchema), 401: errorResponses[401], 403: errorResponses[403], 404: errorResponses[404] },
  }),
  async (c) => {
    const { storeId, staff } = getPos(c);
    const { id } = c.req.valid("param");
    const { data } = await supabaseAdmin
      .from("pos_sync_issues")
      .update({ resolved_at: new Date().toISOString(), resolved_by_staff_id: staff?.id ?? null, resolved_by_user_id: c.get("userId") })
      .eq("id", id)
      .eq("store_id", storeId)
      .is("resolved_at", null)
      .select("id")
      .maybeSingle();
    if (!data) return c.json({ error: "Not found, or already checked" }, 404);
    return c.json({ success: true }, 200);
  }
);
```
The embedded `staff:pos_staff(name)` inside `op:pos_sync_ops(...)` needs PostgREST to see one FK from `pos_sync_ops` to `pos_staff` (there is exactly one, `staff_id`). If the request fails with "more than one relationship", name it: `staff:pos_staff!staff_id(name)`.

- [ ] **Step 6: Sidebar counter** — `src/routes/pos/nav.ts`: add to the `Promise.all` list, visible to owner and manager only (`show.packs` is true for exactly those roles):

```ts
    show.packs
      ? supabaseAdmin.from("pos_sync_issues").select("id", { count: "exact", head: true }).eq("store_id", storeId).is("resolved_at", null).neq("severity", "info")
      : Promise.resolve(null),
```
destructure it as `review`, and add `sync_review: review ? headCount(review) : null,` to `counts`. In `src/validators/pos-nav.ts`, add `sync_review: z.number().int().nullable()` to the counts object.

- [ ] **Step 7: Verify and commit**

```bash
npx tsx --test src/lib/pos-sync-issues.test.ts && npm run typecheck && npm test && npm run openapi
git add -A && git commit -m "feat(pos-sync): review list endpoints and sidebar counter"
```

---

## Task 2: The `sale.cancel` operation (SERVER, test first)

Reuses `pos_cancel_sale` unchanged. Owner or manager only, as online.

**Files:**
- Modify: `src/lib/pos-sync-sales.ts`, `src/lib/pos-sync-sales.test.ts`, `src/lib/pos-sync-handlers.ts`

- [ ] **Step 1: Failing tests** — add to `src/lib/pos-sync-sales.test.ts`:

```ts
import { cancelOutcome, saleCancelPayload } from "./pos-sync-sales";

describe("sale.cancel", () => {
  it("accepts a reason from the list and an optional note", () => {
    assert.equal(saleCancelPayload.safeParse({ sale_id: base.sale_id, reason: "mistake", actor_name: "Amine" }).success, true);
    assert.equal(saleCancelPayload.safeParse({ sale_id: base.sale_id, reason: "bored", actor_name: "Amine" }).success, false);
  });
  it("a cancel already done is fine; a sale the server never got is refused for good", () => {
    assert.deepEqual(cancelOutcome({ code: "already_cancelled", message: "x" }), { status: "applied", result: { already_cancelled: true } });
    assert.equal(cancelOutcome({ code: "not_found", message: "Sale not found." }).status, "rejected");
    assert.equal(cancelOutcome({ code: "invalid_reason", message: "x" }).code, "invalid_reason");
  });
});
```

- [ ] **Step 2: Run, expect failure; implement** — append to `src/lib/pos-sync-sales.ts`:

```ts
import { POS_CANCEL_REASONS } from "../validators/pos-sales";

export const saleCancelPayload = z.object({
  sale_id: uuid,
  reason: z.enum(POS_CANCEL_REASONS),
  note: z.string().trim().max(300).optional(),
  /** Who cancelled it, as shown on the till (staff or owner name). */
  actor_name: z.string().trim().min(1).max(120),
});

/** pos_cancel_sale refused: decide whether that is final. A repeat of a cancel already applied is success. */
export function cancelOutcome(known: { code: string; message: string }): OpOutcome {
  if (known.code === "already_cancelled") return { status: "applied", result: { already_cancelled: true } };
  return { status: "rejected", code: known.code, error: known.message };
}
```
(move the `import` to the top of the file; if importing from `../validators/pos-sales` creates an import cycle, declare the five reasons locally with a comment naming the source).

- [ ] **Step 3: Handler** — in `src/lib/pos-sync-handlers.ts` (extend the `pos-sync-sales` import with `cancelOutcome, saleCancelPayload`):

```ts
  /** Cancel / refund a sale. Queued after its sale.create on the same till, so the sale is always there first. */
  "sale.cancel": async (ctx, payload) => {
    if (ctx.staffRole !== null && ctx.staffRole !== "manager") {
      return { status: "rejected", code: "pos_role_denied", error: "Only the owner or a manager can cancel a sale." };
    }
    const parsed = saleCancelPayload.safeParse(payload);
    if (!parsed.success) return { status: "rejected", code: "invalid_payload", error: parsed.error.issues[0]?.message ?? "Invalid cancel." };
    const p = parsed.data;
    const { data, error } = await supabaseAdmin.rpc("pos_cancel_sale", {
      p_store_id: ctx.storeId,
      p_sale_id: p.sale_id,
      p_reason: p.reason,
      p_note: p.note ?? null,
      p_staff_id: ctx.staffId,
      p_actor_name: p.actor_name,
    });
    if (error || !data) {
      const known = parsePosDbError(error?.message);
      if (known) return cancelOutcome(known);
      throw new Error(error?.message ?? "pos_cancel_sale returned nothing");
    }
    return { status: "applied", result: data };
  },
```

- [ ] **Step 4: Scenario on the scratch database** — append to `scripts/sql/pos-offline-sale-scenarios.sql`, before `ROLLBACK;`:

```sql
-- 12. An offline sale can be cancelled with the online function: stock and the debt come back.
SELECT pos_cancel_sale('b0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000006', 'mistake', NULL, NULL, 'Owner');
SELECT pg_temp.ok('s12 balance 400 -> 100', (SELECT balance = 100 FROM pos_customers WHERE id = 'd0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s12 cancelled', (SELECT cancelled_at IS NOT NULL FROM pos_sales WHERE id = 'f0000000-0000-0000-0000-000000000006'));
```
Run: `scripts/scratch-db.sh psql -f scripts/sql/pos-offline-sale-scenarios.sql 2>&1 | grep -E "ok:|FAILED|ERROR"` → 24 `ok:` lines. (Scenario 12 runs after 8, so it does not disturb the Milk stock checks.)

- [ ] **Step 5: Verify and commit**

```bash
npx tsx --test src/lib/pos-sync-sales.test.ts && npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): sale.cancel operation"
```

---

## Task 3: Local sales remember what to undo (POS)

**Files:**
- Modify: `src/lib/offline/types.ts`, `src/lib/offline/record-sale.ts`, `src/lib/offline/__tests__/record-sale.test.ts`

- [ ] **Step 1: Failing test** — add to `record-sale.test.ts`:

```ts
  it("keeps what a cancel would have to undo", async () => {
    const customer = { id: "c1", name: "Karim", phone: null, balance: 100, creditLimit: null } as never;
    const { sale } = await recordSale(db, input({ paymentType: "CREDIT", customer, amountPaid: 20 }));
    expect(await db.sales.get(sale.id)).toMatchObject({ stockChanges: [{ productId: "p1", delta: -2 }], debt: 200, cancellation: null });
  });
```

- [ ] **Step 2: Implement** — `types.ts`:

```ts
/** A sale made on this till, as the receipt shows it, plus what a cancel must undo. `id` is also its operation id. */
export type LocalSale = Sale & {
  stockChanges: { productId: string; delta: number }[];
  debt: number;
  cancellation: { at: Date; reason: string; note: string | null; byName: string } | null;
};
```
`record-sale.ts`: `await db.sales.put({ ...built.sale, stockChanges: built.stockChanges, debt: built.debt, cancellation: null });`

- [ ] **Step 3: Run, commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): local sales keep stock and debt effects"
```

---

## Task 4: Cancel a sale on the till (POS, test first)

**Files:**
- Create: `src/lib/offline/cancel-sale.ts`, `src/lib/offline/__tests__/cancel-sale.test.ts`

- [ ] **Step 1: Failing tests** — `src/lib/offline/__tests__/cancel-sale.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { cancelSaleLocal } from "@/lib/offline/cancel-sale";
import { PosLocalDb, setMeta } from "@/lib/offline/db";
import { pendingOps } from "@/lib/offline/outbox";
import { recordSale } from "@/lib/offline/record-sale";

let n = 0;
let db: PosLocalDb;
let saleId: string;
beforeEach(async () => {
  db = new PosLocalDb(`cancel-${++n}`);
  await setMeta(db, "device", { id: "d", code: 2, name: "Till 2", retired: false });
  await db.products.put({ id: "p1", title: "Milk", image: "", category: "", barcodes: [], price: 110, stock: 8, min_stock: 0, sale_unit: "each", updated_at: "u" });
  await db.customers.put({ id: "c1", name: "Karim", phone: null, balance: 100, credit_limit: null, updated_at: "u" });
  const customer = { id: "c1", name: "Karim", phone: null, balance: 100, creditLimit: null } as never;
  saleId = (await recordSale(db, { items: [{ productId: "p1", name: "Milk", price: 110, quantity: 2, stock: 8, unit: "EACH" }], paymentType: "CREDIT", customer, amountPaid: 20, cashier: { id: "staff-a", name: "Amine" } })).sale.id;
});
const by = { staffId: "mgr-1", name: "Salim", role: "manager" as const };

describe("cancelSaleLocal", () => {
  it("puts the stock and the debt back and queues the cancel after the sale", async () => {
    await cancelSaleLocal(db, { saleId, reason: "mistake", note: "wrong customer", by, now: new Date("2026-12-06T11:00:00Z") });
    expect((await db.products.get("p1"))?.stock).toBe(8);
    expect((await db.customers.get("c1"))?.balance).toBe(100);
    expect((await db.sales.get(saleId))?.cancellation).toMatchObject({ reason: "mistake", note: "wrong customer", byName: "Salim" });
    const ops = await pendingOps(db);
    expect(ops.map((o) => o.kind)).toEqual(["sale.create", "sale.cancel"]);
    expect(ops[1]).toMatchObject({ staffId: "mgr-1", payload: { sale_id: saleId, reason: "mistake", note: "wrong customer", actor_name: "Salim" } });
  });
  it("never takes a customer below zero", async () => {
    await db.customers.update("c1", { balance: 50 });
    await cancelSaleLocal(db, { saleId, reason: "mistake", by });
    expect((await db.customers.get("c1"))?.balance).toBe(0);
  });
  it("refuses a cashier, a second cancel and a sale this till does not have", async () => {
    await expect(cancelSaleLocal(db, { saleId, reason: "mistake", by: { ...by, role: "cashier" } })).rejects.toThrow("not_allowed");
    await cancelSaleLocal(db, { saleId, reason: "mistake", by });
    await expect(cancelSaleLocal(db, { saleId, reason: "mistake", by })).rejects.toThrow("already_cancelled");
    await expect(cancelSaleLocal(db, { saleId: "nope", reason: "mistake", by })).rejects.toThrow("not_found");
    expect((await pendingOps(db)).filter((o) => o.kind === "sale.cancel")).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run, expect failure; implement** — `src/lib/offline/cancel-sale.ts`

```ts
import type { PosRole } from "@/lib/blink/types/core";
import type { PosLocalDb } from "@/lib/offline/db";
import { enqueue } from "@/lib/offline/outbox";
import { roundMoney } from "@/lib/money";

export type CancelReason = "mistake" | "customer_return" | "wrong_items" | "duplicate" | "other";

export interface CancelSaleInput {
  saleId: string;
  reason: CancelReason;
  note?: string;
  /** Who is cancelling (owner: staffId null). Owner and manager only, as online. */
  by: { staffId: string | null; name: string; role: PosRole };
  now?: Date;
}

/**
 * Cancels a sale made on this till: stock and the customer's debt go back on this PC at once, and a
 * `sale.cancel` operation is queued (the server runs the same `pos_cancel_sale` as the online button).
 * Throws `not_found`, `already_cancelled` or `not_allowed`.
 */
export async function cancelSaleLocal(db: PosLocalDb, input: CancelSaleInput): Promise<void> {
  if (input.by.role !== "owner" && input.by.role !== "manager") throw new Error("not_allowed");
  const now = input.now ?? new Date();
  const note = input.note?.trim() || null;

  await db.transaction("rw", db.tables, async () => {
    const sale = await db.sales.get(input.saleId);
    if (!sale) throw new Error("not_found");
    if (sale.cancellation) throw new Error("already_cancelled");

    await enqueue(
      db,
      { kind: "sale.cancel", payload: { sale_id: sale.id, reason: input.reason, ...(note ? { note } : {}), actor_name: input.by.name }, staffId: input.by.staffId },
      () => now
    );
    await db.sales.update(sale.id, { cancellation: { at: now, reason: input.reason, note, byName: input.by.name } });
    for (const change of sale.stockChanges) {
      const p = await db.products.get(change.productId);
      if (p) await db.products.update(p.id, { stock: Math.round((p.stock - change.delta + Number.EPSILON) * 1000) / 1000 });
    }
    if (sale.debt > 0 && sale.customerId) {
      const c = await db.customers.get(sale.customerId);
      if (c) await db.customers.update(c.id, { balance: Math.max(0, roundMoney(c.balance - sale.debt)) });
    }
  });
}
```

- [ ] **Step 3: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): cancel a till sale locally and queue it"
```

---

## Task 5: This till's sales with their sync state (POS, test first)

**Files:**
- Create: `src/lib/offline/till-sales.ts`, `src/lib/offline/__tests__/till-sales.test.ts`, `src/components/pos/till-sales-sheet.tsx`
- Modify: `src/components/pos/pos-page-client.tsx`, `src/locales/{en,fr,ar}/pos.json`

- [ ] **Step 1: Failing tests** — `src/lib/offline/__tests__/till-sales.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { saleSyncState } from "@/lib/offline/till-sales";

describe("saleSyncState", () => {
  const op = (kind: string, status: string, error: string | null = null) => ({ kind, status, error }) as never;
  it("follows the sale's own operation", () => {
    expect(saleSyncState(op("sale.create", "pending"), [])).toEqual({ state: "waiting", note: null });
    expect(saleSyncState(op("sale.create", "applied"), [])).toEqual({ state: "sent", note: null });
    expect(saleSyncState(op("sale.create", "review"), [])).toEqual({ state: "review", note: null });
    expect(saleSyncState(op("sale.create", "rejected", "No."), [])).toEqual({ state: "refused", note: "No." });
  });
  it("is waiting again while its cancel has not gone, and refused if the cancel was refused", () => {
    expect(saleSyncState(op("sale.create", "applied"), [op("sale.cancel", "pending")])).toEqual({ state: "waiting", note: null });
    expect(saleSyncState(op("sale.create", "applied"), [op("sale.cancel", "rejected", "Sale not found.")])).toEqual({ state: "refused", note: "Sale not found." });
  });
  it("is sent when its record was already cleaned out of the queue", () => {
    expect(saleSyncState(undefined, [])).toEqual({ state: "sent", note: null });
  });
});
```

- [ ] **Step 2: Implement** — `src/lib/offline/till-sales.ts`

```ts
import type { PosLocalDb } from "@/lib/offline/db";
import type { LocalSale, OutboxOp } from "@/lib/offline/types";

export type SaleSyncState = "waiting" | "sent" | "review" | "refused";

/** Where a till sale stands with the server, from its own operation and any cancel queued for it. */
export function saleSyncState(create: OutboxOp | undefined, cancels: OutboxOp[]): { state: SaleSyncState; note: string | null } {
  const refusedCancel = cancels.find((c) => c.status === "rejected");
  if (refusedCancel) return { state: "refused", note: refusedCancel.error };
  if (cancels.some((c) => c.status === "pending")) return { state: "waiting", note: null };
  // Applied operations are pruned from the queue after a while: no record means it went long ago.
  if (!create || create.status === "applied") return { state: "sent", note: null };
  if (create.status === "pending") return { state: "waiting", note: null };
  if (create.status === "review") return { state: "review", note: null };
  return { state: "refused", note: create.error };
}

export interface TillSaleRow {
  sale: LocalSale;
  state: SaleSyncState;
  note: string | null;
}

/** The newest sales made on this till, each with its sync state. */
export async function recentTillSales(db: PosLocalDb, limit = 50): Promise<TillSaleRow[]> {
  const sales = await db.sales.orderBy("saleDate").reverse().limit(limit).toArray();
  const cancels = await db.outbox.where("kind").equals("sale.cancel").toArray().catch(() => db.outbox.filter((o) => o.kind === "sale.cancel").toArray());
  return Promise.all(
    sales.map(async (sale) => {
      const mine = cancels.filter((c) => (c.payload as { sale_id?: string } | null)?.sale_id === sale.id);
      return { sale, ...saleSyncState(await db.outbox.get(sale.id), mine) };
    })
  );
}
```
`outbox` has no index on `kind`; the `.catch` falls back to a filter scan (the queue is small). If Dexie throws synchronously for the missing index instead of rejecting, use only the `filter` form.

- [ ] **Step 3: The sheet** — `src/components/pos/till-sales-sheet.tsx`

```tsx
"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Ban, Clock, CloudCheck, History, Printer, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useCurrency } from "@/hooks/use-currency";
import { usePrintReceipt } from "@/hooks/use-print-receipt";
import { useToast } from "@/hooks/use-toast";
import { cancelSaleLocal, type CancelReason } from "@/lib/offline/cancel-sale";
import { recentTillSales, type SaleSyncState, type TillSaleRow } from "@/lib/offline/till-sales";
import type { ReceiptSale } from "@/lib/print/templates/receipt";

const REASONS: CancelReason[] = ["mistake", "customer_return", "wrong_items", "duplicate", "other"];
const MARK: Record<SaleSyncState, { icon: typeof Clock; tone: string }> = {
  waiting: { icon: Clock, tone: "text-amber-700" },
  sent: { icon: CloudCheck, tone: "text-emerald-700" },
  review: { icon: TriangleAlert, tone: "text-sky-700" },
  refused: { icon: Ban, tone: "text-red-600" },
};

/** "This till's sales": works with no internet, because it only reads this PC's copy. */
export function TillSalesSheet() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { db, syncNow } = useSync();
  const { formatCurrency } = useCurrency();
  const { print } = usePrintReceipt();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState<TillSaleRow | null>(null);
  const [reason, setReason] = useState<CancelReason>("mistake");
  const [note, setNote] = useState("");

  const rows = useLiveQuery(async () => (db && open ? recentTillSales(db) : []), [db, open]) ?? [];
  const canCancel = user?.posRole === "owner" || user?.posRole === "manager";

  const confirmCancel = async () => {
    if (!db || !user || !cancelling) return;
    try {
      await cancelSaleLocal(db, {
        saleId: cancelling.sale.id,
        reason,
        note,
        by: { staffId: user.staff?.id ?? null, name: user.name ?? user.ownerName ?? "", role: user.posRole },
      });
      syncNow();
      toast({ title: t("pos.tillSales.cancelled", { receipt: cancelling.sale.receiptNo }) });
      setCancelling(null);
      setNote("");
    } catch (e) {
      toast({ variant: "destructive", title: t("pos.tillSales.cancelFailed"), description: e instanceof Error ? e.message : "" });
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm">
          <History className="h-4 w-4" aria-hidden />
          {t("pos.tillSales.open")}
        </Button>
      </SheetTrigger>
      <SheetContent className="flex w-full flex-col gap-3 sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{t("pos.tillSales.title")}</SheetTitle>
          <SheetDescription>{t("pos.tillSales.subtitle")}</SheetDescription>
        </SheetHeader>

        {cancelling ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">{t("pos.tillSales.cancelTitle", { receipt: cancelling.sale.receiptNo })}</p>
            <Select value={reason} onValueChange={(v) => setReason(v as CancelReason)}>
              <SelectTrigger aria-label={t("pos.tillSales.reason")}><SelectValue /></SelectTrigger>
              <SelectContent>
                {REASONS.map((r) => <SelectItem key={r} value={r}>{t(`pos.tillSales.reasons.${r}`)}</SelectItem>)}
              </SelectContent>
            </Select>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={t("pos.tillSales.note")} />
            <div className="flex gap-2">
              <Button variant="destructive" onClick={() => void confirmCancel()}>{t("pos.tillSales.confirmCancel")}</Button>
              <Button variant="ghost" onClick={() => setCancelling(null)}>{t("pos.tillSales.back")}</Button>
            </div>
          </div>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("pos.tillSales.empty")}</p>
        ) : (
          <ul className="flex flex-col divide-y overflow-y-auto">
            {rows.map((row) => {
              const { icon: Icon, tone } = MARK[row.state];
              const total = row.sale.totalAmount - row.sale.discount;
              return (
                <li key={row.sale.id} className="flex flex-wrap items-center gap-2 py-3">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className={row.sale.cancellation ? "text-sm font-medium line-through" : "text-sm font-medium"}>
                      <bdi>#{row.sale.receiptNo}</bdi> · {formatCurrency(total)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(row.sale.saleDate).toLocaleString(i18n.language, { dateStyle: "short", timeStyle: "short" })}
                      {row.sale.cashier?.name ? ` · ${row.sale.cashier.name}` : ""}
                      {row.sale.cancellation ? ` · ${t("pos.tillSales.cancelledMark")}` : ""}
                    </span>
                    {row.note ? <span className="text-xs text-red-600"><bdi>{row.note}</bdi></span> : null}
                  </div>
                  <span className={`flex items-center gap-1 text-xs ${tone}`}>
                    <Icon className="h-4 w-4" aria-hidden />
                    {t(`pos.tillSales.state.${row.state}`)}
                  </span>
                  <Button size="icon" variant="ghost" aria-label={t("pos.tillSales.reprint")} onClick={() => void print(row.sale as unknown as ReceiptSale)}>
                    <Printer className="h-4 w-4" aria-hidden />
                  </Button>
                  {canCancel && !row.sale.cancellation && (
                    <Button size="sm" variant="ghost" onClick={() => setCancelling(row)}>{t("pos.tillSales.cancel")}</Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}
```
If `src/components/ui/sheet.tsx` or `textarea.tsx` does not exist, use the dialog and input primitives the repo has (`ls src/components/ui`); if `CloudCheck` is missing from the installed lucide version, use `Check`.

- [ ] **Step 4: Put it on the till** — `src/components/pos/pos-page-client.tsx`: import `TillSalesSheet` and render it inside the scan card's header, replacing `<CardTitle>{t('pos.scanProductTitle')}</CardTitle>` with

```tsx
            <div className="flex items-center justify-between gap-2">
              <CardTitle>{t('pos.scanProductTitle')}</CardTitle>
              <TillSalesSheet />
            </div>
```

- [ ] **Step 5: Texts** — add under the same flat-key convention to the three `pos.json` files. English:

```json
    "pos.tillSales.open": "This till's sales",
    "pos.tillSales.title": "This till's sales",
    "pos.tillSales.subtitle": "The latest sales made on this PC, and whether Blink has received them.",
    "pos.tillSales.empty": "No sale has been made on this till yet.",
    "pos.tillSales.state.waiting": "Waiting",
    "pos.tillSales.state.sent": "Sent",
    "pos.tillSales.state.review": "To review",
    "pos.tillSales.state.refused": "Refused",
    "pos.tillSales.reprint": "Print again",
    "pos.tillSales.cancel": "Cancel sale",
    "pos.tillSales.cancelledMark": "cancelled",
    "pos.tillSales.cancelTitle": "Cancel sale #{{receipt}}",
    "pos.tillSales.reason": "Reason",
    "pos.tillSales.reasons.mistake": "Mistake",
    "pos.tillSales.reasons.customer_return": "Customer returned the goods",
    "pos.tillSales.reasons.wrong_items": "Wrong items",
    "pos.tillSales.reasons.duplicate": "Entered twice",
    "pos.tillSales.reasons.other": "Other",
    "pos.tillSales.note": "Note (optional)",
    "pos.tillSales.confirmCancel": "Cancel the sale",
    "pos.tillSales.back": "Back",
    "pos.tillSales.cancelled": "Sale #{{receipt}} cancelled. Stock is back on the shelf.",
    "pos.tillSales.cancelFailed": "The sale could not be cancelled"
```
French and Arabic: translate the same 23 keys (reuse the wording of the existing cancel dialog in `reports.json` for the five reasons, so the two screens say the same thing).

- [ ] **Step 6: Verify and commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(pos): this till's sales with sync state, reprint and offline cancel"
```

---

## Task 6: Review list page (POS, test first for the wording)

**Files:**
- Create: `src/lib/sync-issue-text.ts`, `src/lib/__tests__/sync-issue-text.test.ts`, `src/app/settings/sync/review/page.tsx`, `src/app/settings/sync/review/actions.ts`, `src/components/sync/review-list.tsx`
- Modify: `src/lib/nav-model.ts`, `src/components/shell/use-nav-status.ts`, `src/middleware.ts`, `src/locales/{en,fr,ar}/sync.json`, `src/locales/{en,fr,ar}/sidebar.json`

- [ ] **Step 1: Failing tests** — `src/lib/__tests__/sync-issue-text.test.ts`

```ts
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
    expect(issueText({ kind: "something_new", details: {} })).toMatchObject({ key: "sync.review.kind.unknown", lines: [] });
  });
});
```

- [ ] **Step 2: Implement** — `src/lib/sync-issue-text.ts`

```ts
/** What a review item says, as translation keys + values (the component formats money and translates). */
export interface IssueText {
  key: string;
  receiptNo: string | null;
  saleId: string | null;
  lines: { key: string; vars: Record<string, string | number> }[];
}

const KNOWN = new Set(["price_differs", "product_deleted", "credit_limit_passed", "customer_missing", "receipt_renumbered", "late_offline"]);
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function issueText(issue: { kind: string; details: Record<string, unknown> }): IssueText {
  const d = issue.details ?? {};
  const rows = Array.isArray(d.lines) ? (d.lines as Record<string, unknown>[]) : [];
  let lines: IssueText["lines"] = [];
  if (issue.kind === "price_differs") {
    lines = rows.map((l) => ({ key: "sync.review.line.price", vars: { title: str(l.title), charged: num(l.charged), catalog: num(l.catalog), quantity: num(l.quantity) } }));
  } else if (issue.kind === "product_deleted") {
    lines = rows.map((l) => ({ key: "sync.review.line.deleted", vars: { title: str(l.title), quantity: num(l.quantity), price: num(l.price) } }));
  } else if (issue.kind === "credit_limit_passed") {
    lines = [{ key: "sync.review.line.limit", vars: { debt: num(d.debt), balance: num(d.balance_after), limit: num(d.credit_limit) } }];
  } else if (issue.kind === "customer_missing") {
    lines = [{ key: "sync.review.line.customer", vars: { debt: num(d.debt) } }];
  } else if (issue.kind === "late_offline") {
    lines = [{ key: "sync.review.line.late", vars: { hours: num(d.hours_late) } }];
  }
  return {
    key: `sync.review.kind.${KNOWN.has(issue.kind) ? issue.kind : "unknown"}`,
    receiptNo: str(d.receipt_no) || null,
    saleId: str(d.sale_id) || null,
    lines,
  };
}
```

- [ ] **Step 3: Server actions** — `src/app/settings/sync/review/actions.ts`

```ts
"use server";

import { getSession } from "@/lib/auth";
import { blinkFetch } from "@/lib/blink/client";

export interface ReviewItem {
  id: string;
  kind: string;
  severity: "info" | "review" | "rejected";
  details: Record<string, unknown>;
  createdAt: string;
  tillName: string | null;
  occurredAt: string | null;
  staffName: string | null;
}

interface ApiIssue {
  id: string;
  kind: string;
  severity: ReviewItem["severity"];
  details: Record<string, unknown>;
  created_at: string;
  till_name: string | null;
  occurred_at: string | null;
  staff_name: string | null;
}

/** Open review items (owner / manager). `error` when offline or not allowed. */
export async function getReviewItems(): Promise<{ items: ReviewItem[]; error?: undefined } | { error: string; items?: undefined }> {
  if (!(await getSession())) return { error: "unauthenticated" };
  try {
    const res = await blinkFetch<{ issues: ApiIssue[] }>("/pos/sync/issues", { query: { status: "open", limit: 200 } });
    return {
      items: res.issues.map((i) => ({ id: i.id, kind: i.kind, severity: i.severity, details: i.details, createdAt: i.created_at, tillName: i.till_name, occurredAt: i.occurred_at, staffName: i.staff_name })),
    };
  } catch {
    return { error: "failed" };
  }
}

export async function resolveReviewItem(id: string): Promise<{ success: boolean }> {
  if (!(await getSession())) return { success: false };
  try {
    await blinkFetch(`/pos/sync/issues/${encodeURIComponent(id)}/resolve`, { method: "POST" });
    return { success: true };
  } catch {
    return { success: false };
  }
}
```

- [ ] **Step 4: The list** — `src/components/sync/review-list.tsx`

```tsx
"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";

import { resolveReviewItem, type ReviewItem } from "@/app/settings/sync/review/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useCurrency } from "@/hooks/use-currency";
import { useToast } from "@/hooks/use-toast";
import { issueText } from "@/lib/sync-issue-text";

const MONEY_VARS = new Set(["charged", "catalog", "price", "debt", "balance", "limit"]);

export function ReviewList({ initialItems }: { initialItems: ReviewItem[] }) {
  const { t, i18n } = useTranslation();
  const { formatCurrency } = useCurrency();
  const { toast } = useToast();
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [pending, startTransition] = useTransition();

  const check = (id: string) =>
    startTransition(async () => {
      const res = await resolveReviewItem(id);
      if (!res.success) {
        toast({ variant: "destructive", title: t("sync.review.failed") });
        return;
      }
      setItems((list) => list.filter((i) => i.id !== id));
      router.refresh();
    });

  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" }) : "");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 p-4 sm:p-6">
      <div>
        <h1 className="font-poppins text-2xl font-semibold">{t("sync.review.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("sync.review.subtitle")}</p>
      </div>
      {items.length === 0 && <p className="text-sm text-muted-foreground">{t("sync.review.empty")}</p>}
      {items.map((item) => {
        const text = issueText(item);
        return (
          <Card key={item.id}>
            <CardContent className="flex flex-col gap-2 p-4">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm font-semibold">{t(text.key)}</span>
                {text.receiptNo && <span className="text-sm text-muted-foreground"><bdi>#{text.receiptNo}</bdi></span>}
              </div>
              <ul className="flex flex-col gap-1 text-sm">
                {text.lines.map((line, i) => (
                  <li key={i}>
                    {t(line.key, Object.fromEntries(Object.entries(line.vars).map(([k, v]) => [k, MONEY_VARS.has(k) && typeof v === "number" ? formatCurrency(v) : v])))}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                {[item.tillName, item.staffName ?? t("sync.review.owner"), when(item.occurredAt)].filter(Boolean).join(" · ")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={pending} onClick={() => check(item.id)}>
                  <Check className="h-4 w-4" aria-hidden />
                  {t("sync.review.checked")}
                </Button>
                {text.saleId && (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/reports/history?sale=${text.saleId}`}>
                      <ExternalLink className="h-4 w-4" aria-hidden />
                      {t("sync.review.openSale")}
                    </Link>
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
```

- [ ] **Step 5: The page** — `src/app/settings/sync/review/page.tsx`

```tsx
import { redirect } from "next/navigation";

import { getReviewItems } from "@/app/settings/sync/review/actions";
import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { ReviewList } from "@/components/sync/review-list";
import { getSession } from "@/lib/auth";

export const metadata = { title: "To review" };

export default async function ReviewPage() {
  if (!(await getSession())) redirect("/login");
  const res = await getReviewItems();
  return (
    <AuthGuard>
      <MainLayout>
        <ReviewList initialItems={res.items ?? []} />
      </MainLayout>
    </AuthGuard>
  );
}
```

- [ ] **Step 6: Navigation and gate** — `src/middleware.ts`: add `{ path: "/settings/sync/review", roles: ADMIN },` **before** `{ path: "/settings/sync", … }`. `src/lib/nav-model.ts`: add `ClipboardCheck` to the lucide import and, directly under the Sync entry,

```ts
      { href: "/settings/sync/review", labelKey: "sidebar.sync_review", icon: ClipboardCheck, roles: ADMIN, counter: "sync_review" },
```
Use the same counter property the other entries use (look at how `customers_owing` or `low_stock` is attached in that file and in `src/components/shell/use-nav-status.ts`, and add `sync_review` to the counts type there). Mark the Sync entry `exact: true` if the model highlights by prefix, so both are not active together. Sidebar labels: `"sidebar.sync_review"`: "To review" / "À vérifier" / "للمراجعة".

- [ ] **Step 7: Texts** — add to `src/locales/en/sync.json`:

```json
    "sync.review.title": "To review",
    "sync.review.subtitle": "Sales Blink recorded as they happened on the till, with something you may want to check.",
    "sync.review.empty": "Nothing to review.",
    "sync.review.checked": "Mark as checked",
    "sync.review.openSale": "Open the sale",
    "sync.review.failed": "Could not save. Check the internet and try again.",
    "sync.review.owner": "Owner",
    "sync.review.kind.price_differs": "Sold at a different price",
    "sync.review.kind.product_deleted": "Sold a product that was deleted",
    "sync.review.kind.credit_limit_passed": "Credit limit passed",
    "sync.review.kind.customer_missing": "Credit sale to a deleted customer",
    "sync.review.kind.receipt_renumbered": "Receipt number changed",
    "sync.review.kind.late_offline": "Sale sent very late",
    "sync.review.kind.unknown": "Needs a look",
    "sync.review.line.price": "{{title}} × {{quantity}}: sold at {{charged}}, current catalog price {{catalog}}.",
    "sync.review.line.deleted": "{{title}} × {{quantity}} at {{price}}: the product no longer exists, so no stock was changed.",
    "sync.review.line.limit": "{{debt}} added on credit. The customer now owes {{balance}}; their limit is {{limit}}.",
    "sync.review.line.customer": "{{debt}} was sold on credit to a customer who was deleted. Nobody owes it in the books.",
    "sync.review.line.late": "This sale reached Blink {{hours}} hours after it was made."
```
French and Arabic: the same 19 keys, translated.

- [ ] **Step 8: Verify and commit**

```bash
npx vitest run src/lib && npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(sync): owner review list with sidebar counter"
```

---

## Task 7: Review, then end-to-end check

- [ ] **Step 1: One review pass** over both branches since the 1A head. Questions to answer: can a cancel be queued for a sale whose `sale.create` was refused (it then fails `not_found` and shows "Refused": correct)? Can a cashier cancel by editing the request (server gate)? Does resolving an issue from store A work with a token of store B? Are money values in review cards formatted and bidi-safe in Arabic?

- [ ] **Step 2: Checklist** (server running with 1A's migration; production build)

| # | Do | See |
|---|---|---|
| 1 | Make the price-difference sale from the 1A checklist (step 8) | Sidebar "To review" shows 1. |
| 2 | Open `/settings/sync/review` as owner | A card "Sold at a different price · #<number>" with the product, both prices, the till, the cashier and the time. |
| 3 | "Open the sale" | Sales history opens on that sale. |
| 4 | "Mark as checked" | The card goes; the counter drops; `resolved_at` is set (user checks). |
| 5 | As a cashier, open `/settings/sync/review` | Sent back to the till. |
| 6 | On the till, "This till's sales" | Today's sales, newest first, each "Sent". |
| 7 | Offline: sell, open the sheet | The new sale is "Waiting". Reprint works. |
| 8 | Offline, as manager: cancel that sale | Marked cancelled; stock back on the grid; two records waiting. |
| 9 | Online | Both sent; `pos_sales.cancelled_at` set, `cancel_reason` as chosen. |
| 10 | As a cashier, open the sheet | No "Cancel sale" button. |

- [ ] **Step 3: Wiki** — update `entities/blink-pos.md` and `log.md`.

---

## Self-review (done while writing)

- **Spec coverage:** review list (§8 "Review list", the Accept action and "Open sale") → Tasks 1, 6; counter via `GET /pos/nav` → Task 1; "waiting" marks → Task 5 (on the till's own sheet; the server history page needs no mark because it only lists what has arrived); cancel applied after its sale → Tasks 2, 4. "Keep mine / keep theirs" is out of scope here and says so.
- **Names checked:** `LocalSale.{stockChanges, debt, cancellation}` written in Task 3, read in Tasks 4–5; `saleCancelPayload` fields (`sale_id, reason, note, actor_name`) match what `cancelSaleLocal` queues; issue kinds match `saleOutcome` in 1A; API fields `till_name, occurred_at, staff_name` match `ApiIssue`.
