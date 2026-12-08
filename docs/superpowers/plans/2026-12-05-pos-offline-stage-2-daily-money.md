# Blink POS Offline — Stage 2 (Daily Money Without Internet) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Customers (list, detail, create, edit, delete, record a payment, write off a debt, void a payment, account statement), the debts page, expenses and other income (list, create, edit, delete, categories) open and work with no internet. They read the till's local database and queue operations; the server applies each operation once, with the same business code as its online endpoint.

**Architecture:** Eight more tables are copied to the till (customer payments, customer sales, customer repairs, expenses, income, both category lists, supplier balances) and the `customers` row gets wider. Every write on these screens is saved locally and queued as an operation in one IndexedDB transaction (`enqueue(db, { kind, payload, apply, staffId })`). New rows carry client UUIDs. The server applies operations through new client-id variants of the SQL functions (the live ones stay untouched), merges a duplicate customer or category into the existing row through an alias table, applies edits field by field (server wins on a clash and the offline value goes to a review item), and flags facts that need a look (a customer pushed below zero, a write-off larger than the debt). The statement, the debts page and the aging are computed on the till with the same pure rules as the server. Six pages become thin so the service worker can cache their shells.

**Tech Stack:** as Stage 1A (Next.js 15, Serwist 9, Dexie 4, Vitest + fake-indexeddb; Hono + zod-openapi, Supabase, node:test, plpgsql).

**Spec:** `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md` (§4, §5, §10, §11) · **Spike rules:** `docs/superpowers/specs/2026-12-05-pos-offline-spike-results.md` · **Depends on:** Stage 1A merged in both worktrees (queue with `staffId`, paged/`replace` pull, `sale.create`, `THIN_PAGES` in `src/app/sw.ts`, `scripts/scratch-db.sh`) and Stage 1B (review list, needed by Task 15). Stage 1C is not needed.

---

## Decisions this plan makes (confirm before executing)

1. **Every write on these screens goes through the queue, online or offline** (customers, payments, expenses, income, categories). One write path; the op id and the row ids are the only protection against saving twice. The live endpoints (`/pos/customers/*`, `/pos/finance/*`) stay for other callers; the POS stops calling them for these screens, and the POS server actions they used are deleted (Tasks 11–13).
2. **Client-generated ids for everything created offline:** customers, payments, expenses, income entries, expense/income categories. They are the primary keys on the server, so the local row and the server row are the same row and the pull simply overwrites the local guess.
3. **New SQL functions, the live ones untouched.** `pos_customer_create_offline`, `pos_record_customer_payment_offline`, `pos_write_off_customer_debt_offline`, `pos_finance_category_create_offline` (migration `20261208120000_pos_offline_money.sql`). Voiding a payment reuses the existing `pos_void_customer_payment` as it is (the payment row already exists under the client id). The arithmetic is copied from the live functions; the migration header says to keep them in step. Expenses and income need no SQL function: the handler inserts with the client id and reuses `canonicalPersonName`, `categoryInStore`, `loadPeople`, `toIso`, `round2` from the online routes.
4. **Duplicates (narrower than the spec, because the live app allows two customers with one phone).** A new customer is merged into an existing one when it has the **same email**, or the **same phone (last 9 digits) and the same name** (case and spaces ignored). Same phone with a different name is created as a separate customer and reported as information (`customer_same_phone`), so a family sharing one phone is not merged into one account. A category is merged when the name is identical (the table already has a unique key on it). A merge is recorded in a new table `pos_sync_aliases (store_id, entity, client_id, server_id)`; every later operation resolves its ids through it (`resolveAlias`), **including the `sale.create` handler of Stage 1A** (Task 3 patches it, otherwise a credit sale to a customer created and merged offline would be reported as "customer deleted"). The merge also writes a tombstone for the client id and touches the surviving row, so the till that created it drops its guess and reads the real row.
5. **Edits are field by field with a snapshot, not a timestamp.** The operation carries `changes` (what the cashier typed) and `base` (the values of those fields as the till saw them). The server applies a field only when its current value still equals `base`; otherwise the server value stays and the offline value goes to a review item `edit_conflict` with `mine`, `theirs` and `base`. A timestamp cannot do this job: `pos_customers.updated_at` moves with every sale and payment (the balance), so "changed since the till last saw it" would nearly always be true. If a conflict changed nothing, the row is touched so every till re-reads it and drops the offline guess. "Keep mine" in the review list queues a fresh edit whose `base` is the server's value (Task 15). The check and the write are two statements: a same-field edit by another till in those milliseconds could be overwritten. Accepted.
6. **Deletes apply only if the row did not change.** The operation carries `base`; if any base field differs, or a business rule fails (customer with a balance or with sales; category in use), nothing is deleted and a `delete_skipped` review item says why. A row already gone counts as done.
7. **Payments are facts.** A customer payment is always recorded (at the time it happened). A balance below zero afterwards creates a `balance_negative` review item. This also applies to online payments now (they go through the same queue); today an overpayment passes silently.
8. **A write-off larger than what is owed is clamped, not refused.** If the server balance dropped since (another till took a payment), the write-off is recorded for what is still owed and flagged `writeoff_clamped`; if nothing is owed no row is written and an information item `writeoff_not_needed` says so. A payment for a customer deleted meanwhile, or a write-off / void by a role that may not do it, is **rejected** and appears in the review list with the amount, so the owner can re-enter it.
9. **Reminders:** sending (WhatsApp / SMS links) is online-only and shows a "needs internet" note offline; marking a customer as reminded is a queued operation (`customer.remind`, latest time wins).
10. **What is copied to the till** (all delta + paged + tombstones unless noted): `customers` (wider row), `customerPayments`, `customerSales` (all credit sales of any age, other sales of customers for 90 days; line items only inside those 90 days), `customerRepairs` (repairs linked to a customer, slim), `expenses`, `expenseCategories`, `income`, `incomeCategories`, and `debtSuppliers` (a `replace` table: suppliers with a balance, so the debts page can show what the shop owes; Stage 3 replaces it with the full supplier tables). Finance rows are sent to every role's session, because a cursor-based pull cannot re-send them when the owner unlocks later; the screens stay role-gated as today. This is the same exposure as every other local table (spec §12).
11. **Statement, debts overview and aging are computed on the till** from local rows with the same pure rules as the server (`buildStatement` is ported; `ageCustomerDebt` already exists on both sides). The same numbers are tested on both sides (Task 7 reuses the server's own test vectors).
12. **Thin pages** (shell cached by the service worker): `/customers`, `/customers/[id]`, `/customers/[id]/statement`, `/debts`, `/expenses`, `/income`. Detail pages read their id with `usePathname()` (helper `routeIdFromPath`), never `useParams()`. The service worker keys all `/customers/<id>` documents to one cached shell; after the first sync the till fetches the shells once so they are cached while online (spike rule 3).
13. **Upgrade forces a full re-pull.** Dexie version 3 deletes the stored pull cursor, so existing tills receive the wider customer rows and the new tables.
14. **Online-only parts** (clear "needs internet" state, never a failure): sending a reminder; opening a repair (`/repairs/...`); the search palette. PDF download of a statement loads two lazy chunks (`html-to-image`, `jspdf`); it is checked in Task 16 and left as is if the chunks are precached.
15. **Forms stay as they are** (react-hook-form + the zod schemas they already use). Only the submit call changes: the screens call the local write functions, which return the same result shapes as the old server actions. Moving these forms to yup is not part of this stage.
16. **A deleted staff member's operations are treated as the owner's** (the Stage 1A `staffResolver`: unknown id → `null`). For role-gated operations (write-off, void, delete expense) that means a cashier who was deleted before the till synced could pass the gate. Not fixed here; reported in the Task 16 notes.

## Scope

In: the screens and operations above, their server handlers, SQL functions, pull tables, review wording, service-worker rules.

Out (later plans): suppliers and supplier payments, stock (Stage 3); limits, rescue file, alerts (Stage 4); the private-customers pages (`/store/customers`, online orders); global search; creating or editing repairs; the sales history page.

## Ground rules

Same as Stage 1A: work only in the worktrees `~/safwanPos-wt/pos-offline` (**POS**) and `~/blink-server-wt/pos-offline` (**SERVER**), branch `feat/pos-offline`; never push, deploy or run DDL on the cloud database (the user applies migrations); every UI text in `en`, `fr`, `ar`; no physical Tailwind classes (`ms-`/`me-`/`ps-`/`pe-`/`text-start`, not `ml-`/`pr-`/`text-left`); commit after each task with the trailer `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Server tests need dummy env vars: export them once per shell (`export SUPABASE_URL=http://x SUPABASE_ANON_KEY=x SUPABASE_SERVICE_ROLE_KEY=x JWT_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx POS_JWT_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx`), then the commands below run as written. The online endpoints keep their behaviour; the only edit to live code is the extraction in Task 3, which must not change a response.

Execution order: SERVER Tasks 1–5, then POS Tasks 6–15, then Task 16. POS Tasks 6–9 need no server; Task 16 needs the migration applied and the server running (ask the user).

## File map

**SERVER**
| File | Responsibility |
|---|---|
| `supabase/migrations/20261208120000_pos_offline_money.sql` | `pos_sync_aliases`, tombstone triggers, the four client-id functions |
| `scripts/sql/pos-offline-money-scenarios.sql` | SQL scenarios for the migration |
| `src/db/schema/pos.ts` | Drizzle mirror of `pos_sync_aliases` |
| `src/lib/pos-customer-write.ts` | Customer form values → columns, delete verdict (shared by the routes and the handlers) |
| `src/routes/pos/customers/crud.ts` | Calls the shared code (same responses) |
| `src/lib/pos-sync-aliases.ts` | `resolveAlias` |
| `src/lib/pos-sync-money.ts` (+ test) | Payloads, role gates, field-by-field edit rules, outcomes (pure) |
| `src/lib/pos-sync-money-handlers.ts` | The 16 operation handlers |
| `src/lib/pos-sync-handlers.ts` | Registers them; `sale.create` resolves the customer alias |
| `src/lib/pos-sync-pull.ts` (+ test) | Wider `customers`, eight new pull tables |

**POS**
| File | Responsibility |
|---|---|
| `src/lib/offline/types.ts`, `db.ts`, `engine.ts` | Local tables v3, forced re-pull, pull registry |
| `src/lib/offline/customer-ledger.ts` (+ test) | Customer detail, statement, debts overview from local rows |
| `src/lib/offline/finance-data.ts` (+ test) | Expenses / income / people view models |
| `src/lib/offline/route-id.ts` (+ test), `src/hooks/use-route-id.ts` | Id from the URL path |
| `src/lib/people.ts` | `canonicalPersonName` |
| `src/lib/offline/write-ctx.ts`, `money-schemas.ts` | Shared by the write functions |
| `src/lib/offline/customer-writes.ts`, `finance-writes.ts` (+ tests) | Save locally + queue |
| `src/hooks/use-money-data.ts`, `src/hooks/use-money-writes.ts` | Live local data; writes bound to the signed-in user |
| `src/components/offline/data-gate.tsx`, `needs-internet.tsx` | First-sync gate, "needs internet" note |
| `src/app/{customers,customers/[id],customers/[id]/statement,debts,expenses,income}/page.tsx` | Thin pages |
| `src/components/{customers,debts,expenses,income}/*-container.tsx` | Read local data, render the existing screens |
| existing `customer-form`, `customer-table`, `payment-sheet`, `write-off-sheet`, `void-payment-dialog`, `reminder-menu`, `expense-*`, `income-*` | Submit calls change |
| `src/lib/offline/thin-pages.ts` (+ test), `warm-shells.ts`, `src/app/sw.ts`, `src/context/sync-context.tsx` | Shell caching |
| `src/lib/sync-issue-text.ts`, `src/components/sync/review-list.tsx`, `src/lib/offline/keep-mine.ts`, `src/components/sync/keep-mine-button.tsx` | Review items for the new kinds, "Keep mine" |
| `src/locales/{en,fr,ar}/sync.json` | All new texts |

Offline operations introduced (kind → handler role gate): `customer.create`, `customer.update`, `customer.delete`, `customer.payment`, `customer.remind` (any role); `customer.writeoff`, `customer.payment.void` (owner, manager, repair); `expense.create`, `expense.update`, `income.create`, `income.update`, `income.delete`, `finance_category.create`, `finance_category.update`, `finance_category.delete` (owner, manager, repair); `expense.delete` (owner, manager). These are the gates of the online routes.

---

## Task 1: Migration — client-id functions, aliases, tombstones (SERVER, scenarios first)

**Files:**
- Create: `supabase/migrations/20261208120000_pos_offline_money.sql`, `scripts/sql/pos-offline-money-scenarios.sql`
- Modify: `src/db/schema/pos.ts`

- [ ] **Step 1: Write the scenarios first** — `scripts/sql/pos-offline-money-scenarios.sql` (one transaction, rolled back, like the Stage 1A scenarios)

```sql
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users (id) VALUES ('a0000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO users (id) VALUES ('a0000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO stores (id, owner_id, name) VALUES
  ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Money shop'),
  ('b0000000-0000-0000-0000-000000000002', 'a0000000-0000-0000-0000-000000000001', 'Other shop');
INSERT INTO pos_customers (id, store_id, name, phone, phone_key, email, balance) VALUES
  ('d0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Karim', '0550123456', '550123456', 'karim@example.com', 100);

CREATE TEMP TABLE r (name text, v jsonb);
CREATE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'SCENARIO FAILED: %', label; END IF; RAISE NOTICE 'ok: %', label; END $$;
CREATE FUNCTION pg_temp.fails(label text, expected text, stmt text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION 'SCENARIO FAILED: % did not raise', label;
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE expected || '%' THEN RAISE; END IF;
  RAISE NOTICE 'ok: % raised %', label, expected;
END $$;

-- 1. A new customer with a new phone is created, with the phone key the live route stores.
INSERT INTO r SELECT 'c1', pos_customer_create_offline('b0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'Amine', '0661000000', NULL, 'Oran', 500, NULL);
SELECT pg_temp.ok('c1 created', (SELECT (v->>'created')::boolean AND v->>'customer_id' = 'e0000000-0000-0000-0000-000000000001' FROM r WHERE name = 'c1'));
SELECT pg_temp.ok('c1 row', (SELECT phone_key = '661000000' AND credit_limit = 500 AND balance = 0 FROM pos_customers WHERE id = 'e0000000-0000-0000-0000-000000000001'));

-- 2. The same operation again: answered as a duplicate, still one row.
INSERT INTO r SELECT 'c2', pos_customer_create_offline('b0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'Amine', '0661000000', NULL, 'Oran', 500, NULL);
SELECT pg_temp.ok('c2 duplicate', (SELECT (v->>'duplicate')::boolean FROM r WHERE name = 'c2'));
SELECT pg_temp.ok('c2 one row', (SELECT count(*) = 1 FROM pos_customers WHERE phone_key = '661000000'));

-- 3. Same phone (written differently) and same name (other case, extra spaces): merged into Karim.
INSERT INTO r SELECT 'c3', pos_customer_create_offline('b0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000003', '  karim  ', '+213 550 12 34 56', NULL, NULL, NULL, NULL);
SELECT pg_temp.ok('c3 merged', (SELECT (v->>'merged')::boolean AND v->>'customer_id' = 'd0000000-0000-0000-0000-000000000001' AND v->>'customer_name' = 'Karim' AND v->>'client_id' = 'e0000000-0000-0000-0000-000000000003' FROM r WHERE name = 'c3'));
SELECT pg_temp.ok('c3 no new row', (SELECT count(*) = 1 FROM pos_customers WHERE phone_key = '550123456'));
SELECT pg_temp.ok('c3 alias', (SELECT count(*) = 1 FROM pos_sync_aliases WHERE entity = 'customer' AND client_id = 'e0000000-0000-0000-0000-000000000003' AND server_id = 'd0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('c3 tombstone for the client id', (SELECT count(*) = 1 FROM pos_tombstones WHERE table_name = 'pos_customers' AND row_id = 'e0000000-0000-0000-0000-000000000003'));

-- 4. The merged id again: still the same answer.
INSERT INTO r SELECT 'c4', pos_customer_create_offline('b0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000003', 'Karim', '0550123456', NULL, NULL, NULL, NULL);
SELECT pg_temp.ok('c4 merged again', (SELECT (v->>'merged')::boolean AND (v->>'duplicate')::boolean AND v->>'customer_id' = 'd0000000-0000-0000-0000-000000000001' FROM r WHERE name = 'c4'));

-- 5. Same phone, different name: created, and reported.
INSERT INTO r SELECT 'c5', pos_customer_create_offline('b0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000005', 'Karim senior', '0550123456', NULL, NULL, NULL, NULL);
SELECT pg_temp.ok('c5 created beside', (SELECT (v->>'created')::boolean AND v->>'same_phone_as' = 'd0000000-0000-0000-0000-000000000001' AND v->>'same_phone_name' = 'Karim' FROM r WHERE name = 'c5'));

-- 6. Same email, other phone and name: merged.
INSERT INTO r SELECT 'c6', pos_customer_create_offline('b0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000006', 'Someone', '0770000000', 'karim@example.com', NULL, NULL, NULL);
SELECT pg_temp.ok('c6 merged by email', (SELECT (v->>'merged')::boolean AND v->>'customer_id' = 'd0000000-0000-0000-0000-000000000001' FROM r WHERE name = 'c6'));

-- 7. A customer id that belongs to another store is refused.
SELECT pg_temp.fails('c7 id of another store', 'id_conflict',
  $$SELECT pos_customer_create_offline('b0000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000001', 'Amine', NULL, NULL, NULL, NULL, NULL)$$);

-- 8. A payment: balance 100 -> 40, dated when it happened, note trimmed.
INSERT INTO r SELECT 'p1', pos_record_customer_payment_offline('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 60, ' cash ', now() - interval '2 hours', NULL, 'a0000000-0000-0000-0000-000000000001');
SELECT pg_temp.ok('p1 balances', (SELECT (v->>'balance_before')::numeric = 100 AND (v->>'balance')::numeric = 40 AND NOT (v->>'duplicate')::boolean AND v->>'customer_name' = 'Karim' FROM r WHERE name = 'p1'));
SELECT pg_temp.ok('p1 row', (SELECT amount = 60 AND notes = 'cash' AND kind = 'payment' AND payment_date < now() - interval '110 minutes' FROM pos_payments WHERE id = 'f0000000-0000-0000-0000-000000000001'));

-- 9. The same payment again: duplicate, the balance does not move twice.
INSERT INTO r SELECT 'p2', pos_record_customer_payment_offline('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 60, 'cash', now(), NULL, NULL);
SELECT pg_temp.ok('p2 duplicate', (SELECT (v->>'duplicate')::boolean AND (v->>'balance')::numeric = 40 FROM r WHERE name = 'p2'));
SELECT pg_temp.ok('p2 balance still 40', (SELECT balance = 40 FROM pos_customers WHERE id = 'd0000000-0000-0000-0000-000000000001'));

-- 10. Paying more than is owed is recorded (a fact); the balance goes below zero.
INSERT INTO r SELECT 'p3', pos_record_customer_payment_offline('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000002', 100, NULL, now(), NULL, NULL);
SELECT pg_temp.ok('p3 negative balance', (SELECT (v->>'balance')::numeric = -60 AND (v->>'balance_before')::numeric = 40 FROM r WHERE name = 'p3'));

-- 11. Refused: customer gone, amount not positive, id of another store.
SELECT pg_temp.fails('p4 no customer', 'customer_not_found',
  $$SELECT pos_record_customer_payment_offline('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000dead', 'f0000000-0000-0000-0000-000000000003', 5, NULL, now(), NULL, NULL)$$);
SELECT pg_temp.fails('p5 zero', 'invalid_amount',
  $$SELECT pos_record_customer_payment_offline('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000004', 0, NULL, now(), NULL, NULL)$$);
SELECT pg_temp.fails('p6 id of another store', 'id_conflict',
  $$SELECT pos_record_customer_payment_offline('b0000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 5, NULL, now(), NULL, NULL)$$);

-- 12. Write-off larger than the debt: clamped to what is owed, balance 0.
UPDATE pos_customers SET balance = 50 WHERE id = 'd0000000-0000-0000-0000-000000000001';
INSERT INTO r SELECT 'w1', pos_write_off_customer_debt_offline('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000010', 80, ' lost ', now(), NULL, NULL);
SELECT pg_temp.ok('w1 clamped', (SELECT (v->>'clamped')::boolean AND (v->>'requested')::numeric = 80 AND (v->>'applied')::numeric = 50 AND (v->>'balance')::numeric = 0 FROM r WHERE name = 'w1'));
SELECT pg_temp.ok('w1 row', (SELECT amount = 50 AND kind = 'write_off' AND notes = 'lost' FROM pos_payments WHERE id = 'f0000000-0000-0000-0000-000000000010'));

-- 13. Write-off when nothing is owed: no row, reported.
INSERT INTO r SELECT 'w2', pos_write_off_customer_debt_offline('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000011', 10, 'x', now(), NULL, NULL);
SELECT pg_temp.ok('w2 nothing to forgive', (SELECT (v->>'nothing_to_forgive')::boolean AND (v->>'applied')::numeric = 0 FROM r WHERE name = 'w2'));
SELECT pg_temp.ok('w2 no row', (SELECT count(*) = 0 FROM pos_payments WHERE id = 'f0000000-0000-0000-0000-000000000011'));

-- 14. A write-off needs a reason; the same write-off again is a duplicate.
SELECT pg_temp.fails('w3 reason', 'reason_required',
  $$SELECT pos_write_off_customer_debt_offline('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000012', 10, '  ', now(), NULL, NULL)$$);
INSERT INTO r SELECT 'w4', pos_write_off_customer_debt_offline('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000010', 80, 'lost', now(), NULL, NULL);
SELECT pg_temp.ok('w4 duplicate', (SELECT (v->>'duplicate')::boolean FROM r WHERE name = 'w4'));

-- 15. The live void function works on a payment created under a client id: the amount goes back.
SELECT * FROM pos_void_customer_payment('b0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'typo', NULL, NULL);
SELECT pg_temp.ok('v1 balance 0 -> 60', (SELECT balance = 60 FROM pos_customers WHERE id = 'd0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.fails('v2 twice', 'already_voided',
  $$SELECT * FROM pos_void_customer_payment('b0000000-0000-0000-0000-000000000001', 'f0000000-0000-0000-0000-000000000001', 'typo', NULL, NULL)$$);

-- 16. Categories: created, repeated, merged by name (separately for expenses and income), type checked.
INSERT INTO r SELECT 'k1', pos_finance_category_create_offline('b0000000-0000-0000-0000-000000000001', 'expense', '90000000-0000-0000-0000-000000000001', 'Rent');
SELECT pg_temp.ok('k1 created', (SELECT (v->>'created')::boolean FROM r WHERE name = 'k1'));
INSERT INTO r SELECT 'k2', pos_finance_category_create_offline('b0000000-0000-0000-0000-000000000001', 'expense', '90000000-0000-0000-0000-000000000001', 'Rent');
SELECT pg_temp.ok('k2 duplicate', (SELECT (v->>'duplicate')::boolean FROM r WHERE name = 'k2'));
INSERT INTO r SELECT 'k3', pos_finance_category_create_offline('b0000000-0000-0000-0000-000000000001', 'expense', '90000000-0000-0000-0000-000000000002', 'Rent');
SELECT pg_temp.ok('k3 merged', (SELECT (v->>'merged')::boolean AND v->>'category_id' = '90000000-0000-0000-0000-000000000001' FROM r WHERE name = 'k3'));
SELECT pg_temp.ok('k3 alias and tombstone', (SELECT count(*) = 1 FROM pos_sync_aliases WHERE entity = 'expense_category' AND client_id = '90000000-0000-0000-0000-000000000002')
  AND (SELECT count(*) = 1 FROM pos_tombstones WHERE table_name = 'pos_expense_categories' AND row_id = '90000000-0000-0000-0000-000000000002'));
INSERT INTO r SELECT 'k4', pos_finance_category_create_offline('b0000000-0000-0000-0000-000000000001', 'income', '90000000-0000-0000-0000-000000000003', 'Rent');
SELECT pg_temp.ok('k4 income list is separate', (SELECT (v->>'created')::boolean FROM r WHERE name = 'k4'));
SELECT pg_temp.fails('k5 type', 'invalid_type',
  $$SELECT pos_finance_category_create_offline('b0000000-0000-0000-0000-000000000001', 'other', '90000000-0000-0000-0000-000000000004', 'X')$$);

-- 17. Deleting rows leaves tombstones so tills can drop them.
INSERT INTO pos_expenses (id, store_id, category_id, description, amount, expense_date)
  VALUES ('80000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000001', 'Lamp', 10, now());
DELETE FROM pos_expenses WHERE id = '80000000-0000-0000-0000-000000000001';
DELETE FROM pos_payments WHERE id = 'f0000000-0000-0000-0000-000000000002';
DELETE FROM pos_expense_categories WHERE id = '90000000-0000-0000-0000-000000000001';
SELECT pg_temp.ok('t1 tombstones', (SELECT count(*) = 3 FROM pos_tombstones
  WHERE (table_name, row_id) IN (('pos_expenses', '80000000-0000-0000-0000-000000000001'), ('pos_payments', 'f0000000-0000-0000-0000-000000000002'), ('pos_expense_categories', '90000000-0000-0000-0000-000000000001'))));

ROLLBACK;
```

- [ ] **Step 2: Run, expect failure**

Run: `scripts/scratch-db.sh start && scripts/scratch-db.sh psql -f scripts/sql/pos-offline-money-scenarios.sql`
Expected: `ERROR: function pos_customer_create_offline(...) does not exist`.

- [ ] **Step 3: The migration** — `supabase/migrations/20261208120000_pos_offline_money.sql`

```sql
-- Blink POS — offline "daily money" (stage 2). Handlers: src/lib/pos-sync-money-handlers.ts.
--
-- The functions below are the client-id variants of what the live till calls
-- (pos_record_customer_payment / pos_write_off_customer_debt in 20261129121030_pos_customers.sql;
-- the customer and category inserts of src/routes/pos/customers/crud.ts and finance/categories.ts).
-- The live ones are NOT changed. Differences: the row id comes from the till (so a repeated
-- operation is answered as a duplicate), the time is when it happened, a duplicate customer or
-- category is merged into the existing row (aliased), and a write-off is clamped instead of refused.
-- KEEP IN STEP with the live functions: rounding, balance arithmetic, the lock on the customer row.
-- scripts/sql/pos-offline-money-scenarios.sql checks all of this; run it after changing either side.
-- pos_void_customer_payment is reused unchanged.

-- ─── Aliases: a client id that was merged into an existing row ─────
CREATE TABLE IF NOT EXISTS public.pos_sync_aliases (
  store_id   uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  entity     text NOT NULL CHECK (entity IN ('customer', 'expense_category', 'income_category')),
  client_id  uuid NOT NULL,
  server_id  uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, entity, client_id)
);
ALTER TABLE public.pos_sync_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_sync_aliases FROM anon, authenticated;

-- ─── Tills keep copies of these tables: remember deletes ───────────
-- (pos_customers and store_products already have the trigger from 20261207120000.)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pos_payments', 'pos_repair_jobs', 'pos_expenses', 'pos_capital_entries', 'pos_expense_categories', 'pos_income_categories']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_tombstone ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_tombstone AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.pos_tombstone()', t, t);
  END LOOP;
END $$;

-- ─── New customer from a till ─────────────────────────────────────
-- Same email, or same phone (last 9 digits) AND same name (case/space-insensitive): merged into the
-- existing customer. Same phone, other name: created and reported (the live app allows it).
CREATE OR REPLACE FUNCTION public.pos_customer_create_offline(
  p_store_id      uuid,
  p_customer_id   uuid,      -- generated on the till
  p_name          text,
  p_phone         text,
  p_email         text,
  p_address       text,
  p_credit_limit  numeric,
  p_blink_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_key        text := nullif(right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 9), '');
  v_norm       text := lower(regexp_replace(btrim(p_name), '\s+', ' ', 'g'));
  v_row        pos_customers%ROWTYPE;
  v_alias      uuid;
  v_match      uuid;
  v_match_name text;
  v_same       uuid;
  v_same_name  text;
BEGIN
  -- One customer create per store at a time, so two tills cannot both miss each other's row.
  PERFORM pg_advisory_xact_lock(hashtextextended('pos_customers:' || p_store_id::text, 0));

  SELECT * INTO v_row FROM pos_customers WHERE id = p_customer_id;
  IF FOUND THEN
    IF v_row.store_id <> p_store_id THEN
      RAISE EXCEPTION 'id_conflict';
    END IF;
    RETURN jsonb_build_object('customer_id', v_row.id, 'customer_name', v_row.name, 'created', false, 'duplicate', true);
  END IF;

  SELECT a.server_id INTO v_alias FROM pos_sync_aliases a
   WHERE a.store_id = p_store_id AND a.entity = 'customer' AND a.client_id = p_customer_id;
  IF FOUND THEN
    SELECT c.name INTO v_match_name FROM pos_customers c WHERE c.id = v_alias;
    RETURN jsonb_build_object('customer_id', v_alias, 'customer_name', v_match_name, 'client_id', p_customer_id, 'merged', true, 'duplicate', true);
  END IF;

  IF p_email IS NOT NULL THEN
    SELECT c.id, c.name INTO v_match, v_match_name FROM pos_customers c
     WHERE c.store_id = p_store_id AND c.email = p_email LIMIT 1;
  END IF;
  IF v_match IS NULL AND v_key IS NOT NULL AND length(v_key) = 9 THEN
    SELECT c.id, c.name INTO v_match, v_match_name FROM pos_customers c
     WHERE c.store_id = p_store_id AND c.phone_key = v_key
       AND lower(regexp_replace(btrim(c.name), '\s+', ' ', 'g')) = v_norm
     ORDER BY c.created_at LIMIT 1;
  END IF;

  IF v_match IS NOT NULL THEN
    INSERT INTO pos_sync_aliases (store_id, entity, client_id, server_id)
    VALUES (p_store_id, 'customer', p_customer_id, v_match) ON CONFLICT DO NOTHING;
    -- The till that made the id drops it and re-reads the real row.
    INSERT INTO pos_tombstones (store_id, table_name, row_id) VALUES (p_store_id, 'pos_customers', p_customer_id);
    UPDATE pos_customers SET updated_at = now() WHERE id = v_match;
    RETURN jsonb_build_object('customer_id', v_match, 'customer_name', v_match_name, 'client_id', p_customer_id, 'merged', true);
  END IF;

  IF v_key IS NOT NULL AND length(v_key) = 9 THEN
    SELECT c.id, c.name INTO v_same, v_same_name FROM pos_customers c
     WHERE c.store_id = p_store_id AND c.phone_key = v_key ORDER BY c.created_at LIMIT 1;
  END IF;

  INSERT INTO pos_customers (id, store_id, name, phone, phone_key, email, address, credit_limit, blink_user_id)
  VALUES (p_customer_id, p_store_id, p_name, p_phone, v_key, p_email, p_address, p_credit_limit, p_blink_user_id);
  RETURN jsonb_build_object('customer_id', p_customer_id, 'customer_name', p_name, 'created', true,
                            'same_phone_as', v_same, 'same_phone_name', v_same_name);
END $$;

-- ─── A customer's payment, made on a till ─────────────────────────
-- Like pos_record_customer_payment, plus: the payment id comes from the till (repeat = duplicate),
-- payment_date is when it happened, and the result says what the balance was before.
CREATE OR REPLACE FUNCTION public.pos_record_customer_payment_offline(
  p_store_id      uuid,
  p_customer_id   uuid,
  p_payment_id    uuid,
  p_amount        numeric,
  p_notes         text,
  p_occurred_at   timestamptz,
  p_staff_id      uuid,
  p_actor_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_amount   numeric(12,2) := round(p_amount, 2);
  v_existing pos_payments%ROWTYPE;
  v_name     text;
  v_before   numeric(12,2);
  v_after    numeric(12,2);
BEGIN
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;

  SELECT * INTO v_existing FROM pos_payments WHERE id = p_payment_id;
  IF FOUND THEN
    IF v_existing.store_id <> p_store_id THEN
      RAISE EXCEPTION 'id_conflict';
    END IF;
    SELECT c.name, c.balance INTO v_name, v_after FROM pos_customers c WHERE c.id = v_existing.customer_id;
    RETURN jsonb_build_object('payment_id', p_payment_id, 'customer_id', v_existing.customer_id, 'customer_name', v_name,
                              'balance', v_after, 'duplicate', true);
  END IF;

  SELECT c.name, c.balance INTO v_name, v_before
    FROM pos_customers c
   WHERE c.id = p_customer_id AND c.store_id = p_store_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'customer_not_found';
  END IF;

  INSERT INTO pos_payments (id, store_id, customer_id, amount, notes, kind, payment_date, staff_id, actor_user_id)
  VALUES (p_payment_id, p_store_id, p_customer_id, v_amount, nullif(btrim(p_notes), ''), 'payment',
          least(coalesce(p_occurred_at, now()), now()), p_staff_id, p_actor_user_id);

  UPDATE pos_customers c SET balance = round(c.balance - v_amount, 2)
   WHERE c.id = p_customer_id
   RETURNING c.balance INTO v_after;

  RETURN jsonb_build_object('payment_id', p_payment_id, 'customer_id', p_customer_id, 'customer_name', v_name,
                            'balance_before', v_before, 'balance', v_after, 'duplicate', false);
END $$;

-- ─── A write-off, made on a till ──────────────────────────────────
-- Like pos_write_off_customer_debt, except it never refuses for "more than owed": it forgives what
-- is still owed (the balance may have dropped since the till last synced) and says so.
CREATE OR REPLACE FUNCTION public.pos_write_off_customer_debt_offline(
  p_store_id      uuid,
  p_customer_id   uuid,
  p_payment_id    uuid,
  p_amount        numeric,
  p_reason        text,
  p_occurred_at   timestamptz,
  p_staff_id      uuid,
  p_actor_user_id uuid
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_amount   numeric(12,2) := round(p_amount, 2);
  v_existing pos_payments%ROWTYPE;
  v_name     text;
  v_before   numeric(12,2);
  v_after    numeric(12,2);
  v_apply    numeric(12,2);
BEGIN
  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'invalid_amount';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'reason_required';
  END IF;

  SELECT * INTO v_existing FROM pos_payments WHERE id = p_payment_id;
  IF FOUND THEN
    IF v_existing.store_id <> p_store_id THEN
      RAISE EXCEPTION 'id_conflict';
    END IF;
    SELECT c.name, c.balance INTO v_name, v_after FROM pos_customers c WHERE c.id = v_existing.customer_id;
    RETURN jsonb_build_object('payment_id', p_payment_id, 'customer_id', v_existing.customer_id, 'customer_name', v_name,
                              'balance', v_after, 'duplicate', true);
  END IF;

  SELECT c.name, c.balance INTO v_name, v_before
    FROM pos_customers c
   WHERE c.id = p_customer_id AND c.store_id = p_store_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'customer_not_found';
  END IF;

  IF v_before <= 0 THEN
    RETURN jsonb_build_object('payment_id', NULL, 'customer_id', p_customer_id, 'customer_name', v_name, 'requested', v_amount,
                              'applied', 0, 'balance_before', v_before, 'balance', v_before,
                              'clamped', false, 'nothing_to_forgive', true, 'duplicate', false);
  END IF;

  v_apply := least(v_amount, round(v_before, 2));
  INSERT INTO pos_payments (id, store_id, customer_id, amount, notes, kind, payment_date, staff_id, actor_user_id)
  VALUES (p_payment_id, p_store_id, p_customer_id, v_apply, btrim(p_reason), 'write_off',
          least(coalesce(p_occurred_at, now()), now()), p_staff_id, p_actor_user_id);

  UPDATE pos_customers c SET balance = round(c.balance - v_apply, 2)
   WHERE c.id = p_customer_id
   RETURNING c.balance INTO v_after;

  RETURN jsonb_build_object('payment_id', p_payment_id, 'customer_id', p_customer_id, 'customer_name', v_name, 'requested', v_amount,
                            'applied', v_apply, 'balance_before', v_before, 'balance', v_after,
                            'clamped', v_apply < v_amount, 'nothing_to_forgive', false, 'duplicate', false);
END $$;

-- ─── A new expense / income category, made on a till ──────────────
-- p_type 'expense' | 'income'. A category with the same name already exists: merged (aliased).
CREATE OR REPLACE FUNCTION public.pos_finance_category_create_offline(
  p_store_id    uuid,
  p_type        text,
  p_category_id uuid,
  p_name        text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_table    text;
  v_entity   text;
  v_store    uuid;
  v_existing uuid;
BEGIN
  IF p_type NOT IN ('expense', 'income') THEN
    RAISE EXCEPTION 'invalid_type';
  END IF;
  v_table := CASE p_type WHEN 'expense' THEN 'pos_expense_categories' ELSE 'pos_income_categories' END;
  v_entity := p_type || '_category';
  PERFORM pg_advisory_xact_lock(hashtextextended(v_table || ':' || p_store_id::text, 0));

  EXECUTE format('SELECT store_id FROM public.%I WHERE id = $1', v_table) INTO v_store USING p_category_id;
  IF v_store IS NOT NULL THEN
    IF v_store <> p_store_id THEN
      RAISE EXCEPTION 'id_conflict';
    END IF;
    RETURN jsonb_build_object('category_id', p_category_id, 'created', false, 'duplicate', true);
  END IF;

  SELECT a.server_id INTO v_existing FROM pos_sync_aliases a
   WHERE a.store_id = p_store_id AND a.entity = v_entity AND a.client_id = p_category_id;
  IF FOUND THEN
    RETURN jsonb_build_object('category_id', v_existing, 'client_id', p_category_id, 'merged', true, 'duplicate', true);
  END IF;

  EXECUTE format('SELECT id FROM public.%I WHERE store_id = $1 AND name = $2', v_table) INTO v_existing USING p_store_id, p_name;
  IF v_existing IS NOT NULL THEN
    INSERT INTO pos_sync_aliases (store_id, entity, client_id, server_id)
    VALUES (p_store_id, v_entity, p_category_id, v_existing) ON CONFLICT DO NOTHING;
    INSERT INTO pos_tombstones (store_id, table_name, row_id) VALUES (p_store_id, v_table, p_category_id);
    EXECUTE format('UPDATE public.%I SET updated_at = now() WHERE id = $1', v_table) USING v_existing;
    RETURN jsonb_build_object('category_id', v_existing, 'client_id', p_category_id, 'merged', true);
  END IF;

  EXECUTE format('INSERT INTO public.%I (id, store_id, name) VALUES ($1, $2, $3)', v_table) USING p_category_id, p_store_id, p_name;
  RETURN jsonb_build_object('category_id', p_category_id, 'created', true);
END $$;

REVOKE EXECUTE ON FUNCTION public.pos_customer_create_offline(uuid, uuid, text, text, text, text, numeric, uuid) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pos_record_customer_payment_offline(uuid, uuid, uuid, numeric, text, timestamptz, uuid, uuid) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pos_write_off_customer_debt_offline(uuid, uuid, uuid, numeric, text, timestamptz, uuid, uuid) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pos_finance_category_create_offline(uuid, text, uuid, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_customer_create_offline(uuid, uuid, text, text, text, text, numeric, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pos_record_customer_payment_offline(uuid, uuid, uuid, numeric, text, timestamptz, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pos_write_off_customer_debt_offline(uuid, uuid, uuid, numeric, text, timestamptz, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pos_finance_category_create_offline(uuid, text, uuid, text) TO service_role;

NOTIFY pgrst, 'reload schema';
```

- [ ] **Step 4: Run the scenarios, expect every `ok:` line**

```bash
scripts/scratch-db.sh apply supabase/migrations/20261208120000_pos_offline_money.sql
scripts/scratch-db.sh psql -f scripts/sql/pos-offline-money-scenarios.sql 2>&1 | grep -E "ok:|FAILED|ERROR"
```
Expected: 34 lines starting `NOTICE:  ok:` (labels `c1 created` … `t1 tombstones`), no `FAILED`, no `ERROR`. If the scratch schema rejects the `stores` / `users` inserts for a missing NOT NULL column, add the column with a dummy value to those inserts only. Also run `scripts/scratch-db.sh reset` once: it must still print `0 failed` (the migration replays on a clean database).

- [ ] **Step 5: Drizzle mirror** — in `src/db/schema/pos.ts`, add `primaryKey` to the `drizzle-orm/pg-core` import list and, after `posTombstones`:

```ts
export const posSyncAliases = pgTable(
  "pos_sync_aliases",
  {
    storeId: storeId(),
    entity: text("entity").notNull(),
    clientId: uuid("client_id").notNull(),
    serverId: uuid("server_id").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.entity, t.clientId] })]
);
```

- [ ] **Step 6: Typecheck, commit**

```bash
npm run typecheck
git add -A && git commit -m "feat(pos-sync): client-id payment, write-off, customer and category functions; aliases; tombstones

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 2: The rules that need no database (SERVER, test first)

Payload shapes, who may do what, the field-by-field edit rules, and what each result raises for the review list. Pure: no I/O, so it is tested without a database. The handlers (Tasks 3–4) are thin around it.

**Files:**
- Create: `src/lib/pos-sync-money.ts`, `src/lib/pos-sync-money.test.ts`

- [ ] **Step 1: Failing tests** — `src/lib/pos-sync-money.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CUSTOMER_FIELDS,
  EXPENSE_FIELDS,
  canDo,
  customerCreateOutcome,
  customerCreatePayload,
  customerPaymentPayload,
  customerUpdatePayload,
  deleteSkipped,
  editOutcome,
  expenseUpdatePayload,
  normalizeCustomerFields,
  paymentOutcome,
  planDelete,
  planEdit,
  rejection,
  runEdit,
  sameValue,
  writeOffOutcome,
  type EditStore,
} from "./pos-sync-money";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("payloads", () => {
  it("a customer create carries its own id and the live form rules", () => {
    assert.equal(customerCreatePayload.safeParse({ customer_id: id(1), name: "Amine", phone: "0661000000", credit_limit: 500 }).success, true);
    assert.equal(customerCreatePayload.safeParse({ customer_id: "x", name: "Amine" }).success, false);
    assert.equal(customerCreatePayload.safeParse({ customer_id: id(1), name: "Amine", email: "not-an-email" }).success, false);
    assert.equal(customerCreatePayload.safeParse({ customer_id: id(1), name: "  " }).success, false);
  });
  it("an edit carries what changed and what the till saw", () => {
    const ok = customerUpdatePayload.safeParse({ customer_id: id(1), changes: { name: "Karim B" }, base: { name: "Karim" } });
    assert.equal(ok.success, true);
    assert.equal(customerUpdatePayload.safeParse({ customer_id: id(1), changes: { name: "Karim B" } }).success, false);
    assert.equal(expenseUpdatePayload.safeParse({ expense_id: id(2), changes: { amount: 12.5 }, base: { amount: 10 } }).success, true);
  });
  it("a payment needs a positive amount", () => {
    assert.equal(customerPaymentPayload.safeParse({ payment_id: id(3), customer_id: id(1), amount: 60 }).success, true);
    assert.equal(customerPaymentPayload.safeParse({ payment_id: id(3), customer_id: id(1), amount: 0 }).success, false);
  });
});

describe("who may do what", () => {
  it("follows the gates of the online routes", () => {
    assert.equal(canDo("customer.payment", "cashier"), true);
    assert.equal(canDo("customer.writeoff", "cashier"), false);
    assert.equal(canDo("customer.writeoff", "manager"), true);
    assert.equal(canDo("customer.writeoff", null), true);
    assert.equal(canDo("customer.payment.void", "repair"), true);
    assert.equal(canDo("expense.create", "cashier"), false);
    assert.equal(canDo("expense.delete", "repair"), false);
    assert.equal(canDo("expense.delete", "manager"), true);
    assert.equal(canDo("income.delete", "repair"), true);
    assert.equal(canDo("something.else", null), false);
  });
});

describe("comparing values", () => {
  it("treats the same money, the same instant and blank-as-null as equal", () => {
    assert.equal(sameValue("money", 12.5, "12.50"), true);
    assert.equal(sameValue("money", 12.5, 12.51), false);
    assert.equal(sameValue("date", "2026-12-05T10:00:00+00:00", "2026-12-05T10:00:00.000Z"), true);
    assert.equal(sameValue("text", null, "  "), true);
    assert.equal(sameValue("text", "Karim", "karim"), false);
    assert.equal(sameValue("money", 0, null), false); // limit 0 is not "no limit"
  });
});

describe("planEdit", () => {
  const current = { name: "Karim", phone: "0550123456", email: null, address: null, credit_limit: null };
  it("applies a field nobody changed on the server", () => {
    const p = planEdit(CUSTOMER_FIELDS, current, { name: "Karim" }, { name: "Karim B" });
    assert.deepEqual(p, { patch: { name: "Karim B" }, applied: ["name"], conflicts: [] });
  });
  it("keeps the server value and reports both when the server field changed", () => {
    const p = planEdit(CUSTOMER_FIELDS, { ...current, name: "Karim Benali" }, { name: "Karim" }, { name: "Karim B" });
    assert.deepEqual(p.patch, {});
    assert.deepEqual(p.conflicts, [{ field: "name", mine: "Karim B", theirs: "Karim Benali", base: "Karim" }]);
  });
  it("is quiet when the server already has what the till wants", () => {
    const p = planEdit(CUSTOMER_FIELDS, { ...current, name: "Karim B" }, { name: "Karim" }, { name: "Karim B" });
    assert.deepEqual(p, { patch: {}, applied: ["name"], conflicts: [] });
  });
  it("decides each field on its own", () => {
    const p = planEdit(CUSTOMER_FIELDS, { ...current, phone: "0770000000" }, { name: "Karim", phone: "0550123456" }, { name: "Karim B", phone: "0661111111" });
    assert.deepEqual(p.patch, { name: "Karim B" });
    assert.deepEqual(p.conflicts.map((c) => c.field), ["phone"]);
  });
  it("ignores fields it does not know", () => {
    assert.deepEqual(planEdit(EXPENSE_FIELDS, {}, {}, { balance: 5 }), { patch: {}, applied: [], conflicts: [] });
  });
});

describe("planDelete", () => {
  it("lists the fields that changed on the server since the till saw them", () => {
    const current = { name: "Karim B", phone: "0550123456", email: null, address: null, credit_limit: null };
    assert.deepEqual(planDelete(CUSTOMER_FIELDS, current, { name: "Karim", phone: "0550123456" }), ["name"]);
    assert.deepEqual(planDelete(CUSTOMER_FIELDS, current, { name: "Karim B" }), []);
  });
});

function fakeStore(row: Record<string, unknown> | null, over: Partial<EditStore> = {}) {
  const saved: Record<string, unknown>[] = [];
  const state = { touched: 0 };
  const store: EditStore = {
    load: async () => (row ? { ...row, updated_at: "u" } : null),
    save: async (patch) => {
      saved.push(patch);
      return "ok";
    },
    touch: async () => {
      state.touched++;
    },
    ...over,
  };
  return { store, saved, state };
}

describe("runEdit", () => {
  const row = { name: "Karim", phone: "0550123456", email: null, address: null, credit_limit: null };
  it("saves the fields that are clear", async () => {
    const { store, saved } = fakeStore(row);
    const run = await runEdit(store, CUSTOMER_FIELDS, { name: "Karim B" }, { name: "Karim" });
    assert.equal(run.state, "done");
    assert.deepEqual(saved, [{ name: "Karim B" }]);
  });
  it("touches the row when a clash left nothing to save, so tills re-read it", async () => {
    const { store, saved, state } = fakeStore({ ...row, name: "Other" });
    const run = await runEdit(store, CUSTOMER_FIELDS, { name: "Karim B" }, { name: "Karim" });
    assert.equal(run.state === "done" && run.plan.conflicts.length, 1);
    assert.deepEqual(saved, []);
    assert.equal(state.touched, 1);
  });
  it("sets aside a value the database refuses and saves the rest", async () => {
    let calls = 0;
    const { store, saved } = fakeStore(row, {
      save: async (patch) => {
        calls++;
        if ("email" in patch) return { field: "email", reason: "email_taken" };
        saved.push(patch);
        return "ok";
      },
    });
    const run = await runEdit(store, CUSTOMER_FIELDS, { name: "Karim B", email: "a@b.c" }, { name: "Karim", email: null });
    assert.equal(calls, 2);
    assert.deepEqual(saved, [{ name: "Karim B" }]);
    assert.ok(run.state === "done");
    if (run.state === "done") assert.deepEqual(run.plan.conflicts, [{ field: "email", mine: "a@b.c", theirs: null, base: null, reason: "email_taken" }]);
  });
  it("reports a row that is gone", async () => {
    const { store } = fakeStore(null);
    assert.deepEqual(await runEdit(store, CUSTOMER_FIELDS, { name: "x" }, { name: "y" }), { state: "missing" });
  });
});

describe("normalizeCustomerFields", () => {
  it("applies the live route's rules: blank to null, trimmed, limit rounded", () => {
    assert.deepEqual(normalizeCustomerFields({ name: " Amine ", phone: "  ", email: "a@b.c", address: undefined, credit_limit: 12.346 }), {
      name: "Amine",
      phone: null,
      email: "a@b.c",
      credit_limit: 12.35,
    });
    assert.deepEqual(normalizeCustomerFields({ credit_limit: null }), { credit_limit: null });
  });
});

describe("outcomes", () => {
  const pay = { payment_id: id(3), customer_id: id(1), customer_name: "Karim", balance_before: 40, balance: -60, duplicate: false };
  it("a payment that leaves the customer in credit is recorded and flagged", () => {
    const o = paymentOutcome(pay, 100);
    assert.equal(o.status, "review");
    assert.deepEqual(o.issues!.map((i) => [i.kind, i.severity]), [["balance_negative", "review"]]);
    assert.deepEqual(o.result, { payment_id: id(3), customer_id: id(1), balance: -60 });
  });
  it("a normal payment and a repeated one are quiet", () => {
    assert.equal(paymentOutcome({ ...pay, balance: 10 }, 30).status, "applied");
    assert.equal(paymentOutcome({ ...pay, duplicate: true }, 100).status, "applied");
  });
  it("a write-off that was clamped, or not needed, says so", () => {
    const base = { payment_id: id(4), customer_id: id(1), customer_name: "Karim", requested: 80, applied: 50, balance_before: 50, balance: 0, clamped: true, nothing_to_forgive: false, duplicate: false };
    const clamped = writeOffOutcome(base);
    assert.equal(clamped.status, "review");
    assert.equal(clamped.issues![0].kind, "writeoff_clamped");
    const none = writeOffOutcome({ ...base, payment_id: null, applied: 0, clamped: false, nothing_to_forgive: true });
    assert.deepEqual(none.issues!.map((i) => [i.kind, i.severity]), [["writeoff_not_needed", "info"]]);
    assert.equal(none.status, "applied");
    assert.equal(writeOffOutcome({ ...base, clamped: false, requested: 50 }).status, "applied");
  });
  it("a merged customer is information only", () => {
    const o = customerCreateOutcome({ customer_id: id(1), customer_name: "Karim", client_id: id(9), merged: true });
    assert.equal(o.status, "applied");
    assert.deepEqual(o.issues!.map((i) => [i.kind, i.severity]), [["customer_merged", "info"]]);
    const same = customerCreateOutcome({ customer_id: id(9), customer_name: "Karim senior", created: true, same_phone_as: id(1), same_phone_name: "Karim" });
    assert.deepEqual(same.issues!.map((i) => i.kind), ["customer_same_phone"]);
    assert.deepEqual(customerCreateOutcome({ customer_id: id(9), customer_name: "A", created: true }).issues, []);
  });
  it("an edit with a clash is review, with both values", () => {
    const o = editOutcome("customer", id(1), "Karim", { state: "done", row: { name: "Karim Benali" }, plan: { patch: {}, applied: [], conflicts: [{ field: "name", mine: "Karim B", theirs: "Karim Benali", base: "Karim" }] } });
    assert.equal(o.status, "review");
    assert.deepEqual(o.issues![0], {
      kind: "edit_conflict",
      severity: "review",
      details: { entity: "customer", id: id(1), label: "Karim", fields: [{ field: "name", mine: "Karim B", theirs: "Karim Benali", base: "Karim" }] },
    });
    assert.equal(editOutcome("customer", id(1), "Karim", { state: "missing" }).status, "rejected");
  });
  it("a delete that was skipped is listed, a rejected operation says what was lost", () => {
    const s = deleteSkipped("customer", id(1), "Karim", "has_balance");
    assert.equal(s.status, "review");
    assert.equal(s.issues![0].kind, "delete_skipped");
    const r = rejection("customer.payment", "customer_not_found", "Customer not found.", { amount: 60 });
    assert.equal(r.status, "rejected");
    assert.deepEqual(r.issues![0], { kind: "op_rejected", severity: "rejected", details: { op_kind: "customer.payment", reason: "customer_not_found", amount: 60 } });
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync-money.test.ts` → `Cannot find module './pos-sync-money'`.

- [ ] **Step 3: Implement** — `src/lib/pos-sync-money.ts`

```ts
// Blink POS offline sync — the "daily money" operations: payloads, who may do what, the field-by-field
// edit rules, and which review items a result raises. No I/O: the handlers are in pos-sync-money-handlers.ts.
import { z } from "zod";
import { posRoleAllowed, type PosStaffRole } from "./pos-auth";
import type { OpIssue, OpOutcome } from "./pos-sync";
import { blankToNull, round2 } from "./pos-customers";
import {
  posCustomerBodySchema,
  posCustomerPatchSchema,
  posCustomerPaymentBodySchema,
  posCustomerVoidBodySchema,
  posCustomerWriteOffBodySchema,
} from "../validators/pos-customers";
import { posExpenseBody, posFinanceCategoryBody, posIncomeEntryBody } from "../validators/pos-finance";

const uuid = z.string().uuid();

// ─── Payloads (the live form rules plus the ids the till made) ──────────
/** The values of the edited fields as the till last saw them. */
const profileBase = z.object({
  name: z.string().nullish(),
  phone: z.string().nullish(),
  email: z.string().nullish(),
  address: z.string().nullish(),
  credit_limit: z.number().nullish(),
});
export const customerCreatePayload = posCustomerBodySchema.extend({ customer_id: uuid });
export const customerUpdatePayload = z.object({ customer_id: uuid, changes: posCustomerPatchSchema, base: profileBase });
export const customerDeletePayload = z.object({ customer_id: uuid, base: profileBase });
export const customerPaymentPayload = posCustomerPaymentBodySchema.extend({ payment_id: uuid, customer_id: uuid });
export const customerWriteOffPayload = posCustomerWriteOffBodySchema.extend({ payment_id: uuid, customer_id: uuid });
export const customerVoidPayload = posCustomerVoidBodySchema.extend({ payment_id: uuid });
export const customerRemindPayload = z.object({ customer_id: uuid });

const expenseBase = z.object({
  description: z.string().nullish(),
  amount: z.number().nullish(),
  expense_date: z.string().nullish(),
  category_id: z.string().nullish(),
  person_name: z.string().nullish(),
});
export const expenseCreatePayload = posExpenseBody.extend({ expense_id: uuid });
export const expenseUpdatePayload = z.object({ expense_id: uuid, changes: posExpenseBody.partial(), base: expenseBase });
export const expenseDeletePayload = z.object({ expense_id: uuid, base: expenseBase });

const incomeBase = z.object({
  details: z.string().nullish(),
  amount: z.number().nullish(),
  entry_date: z.string().nullish(),
  category_id: z.string().nullish(),
  person_name: z.string().nullish(),
});
export const incomeCreatePayload = posIncomeEntryBody.extend({ income_id: uuid });
export const incomeUpdatePayload = z.object({ income_id: uuid, changes: posIncomeEntryBody.partial(), base: incomeBase });
export const incomeDeletePayload = z.object({ income_id: uuid, base: incomeBase });

const categoryType = z.enum(["expense", "income"]);
const categoryBase = z.object({ name: z.string().nullish() });
export const categoryCreatePayload = posFinanceCategoryBody.extend({ type: categoryType, category_id: uuid });
export const categoryUpdatePayload = z.object({ type: categoryType, category_id: uuid, changes: posFinanceCategoryBody.partial(), base: categoryBase });
export const categoryDeletePayload = z.object({ type: categoryType, category_id: uuid, base: categoryBase });

// ─── Who may do what (the gates of the online routes) ───────────────────
const MANAGER_REPAIR: readonly PosStaffRole[] = ["manager", "repair"];
const GATES: Record<string, "any" | readonly PosStaffRole[]> = {
  "customer.create": "any",
  "customer.update": "any",
  "customer.delete": "any",
  "customer.payment": "any",
  "customer.remind": "any",
  "customer.writeoff": MANAGER_REPAIR,
  "customer.payment.void": MANAGER_REPAIR,
  "expense.create": MANAGER_REPAIR,
  "expense.update": MANAGER_REPAIR,
  "expense.delete": ["manager"],
  "income.create": MANAGER_REPAIR,
  "income.update": MANAGER_REPAIR,
  "income.delete": MANAGER_REPAIR,
  "finance_category.create": MANAGER_REPAIR,
  "finance_category.update": MANAGER_REPAIR,
  "finance_category.delete": MANAGER_REPAIR,
};

/** `role` null = the owner, who always passes. An unknown kind is refused. */
export function canDo(kind: string, role: PosStaffRole | null): boolean {
  const gate = GATES[kind];
  if (!gate) return false;
  if (gate === "any") return true;
  return posRoleAllowed(role ? { role } : null, gate);
}

// ─── Field-by-field edits ───────────────────────────────────────────────
export type FieldKind = "text" | "money" | "date" | "id";
export const CUSTOMER_FIELDS: Record<string, FieldKind> = { name: "text", phone: "text", email: "text", address: "text", credit_limit: "money" };
export const EXPENSE_FIELDS: Record<string, FieldKind> = { description: "text", amount: "money", expense_date: "date", category_id: "id", person_name: "text" };
export const INCOME_FIELDS: Record<string, FieldKind> = { details: "text", amount: "money", entry_date: "date", category_id: "id", person_name: "text" };
export const CATEGORY_FIELDS: Record<string, FieldKind> = { name: "text" };

const isBlank = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/** Equal as the database would see it: money to the cent, dates as instants, blank = null. */
export function sameValue(kind: FieldKind, a: unknown, b: unknown): boolean {
  if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b);
  switch (kind) {
    case "money":
      return Math.round(Number(a) * 100) === Math.round(Number(b) * 100);
    case "date":
      return Date.parse(String(a)) === Date.parse(String(b));
    case "text":
      return String(a).trim() === String(b).trim();
    default:
      return String(a) === String(b);
  }
}

export interface FieldConflict {
  field: string;
  mine: unknown;
  theirs: unknown;
  base: unknown;
  /** Why a value could not be stored (`email_taken`, `name_taken`, `category_missing`); absent = the server value changed. */
  reason?: string;
  mine_label?: string;
  theirs_label?: string;
}
export interface EditPlan {
  patch: Record<string, unknown>;
  applied: string[];
  conflicts: FieldConflict[];
}

/** Which of the till's changes can be applied: a field only when the server still has what the till saw. */
export function planEdit(fields: Record<string, FieldKind>, current: Record<string, unknown>, base: Record<string, unknown>, changes: Record<string, unknown>): EditPlan {
  const plan: EditPlan = { patch: {}, applied: [], conflicts: [] };
  for (const [field, mine] of Object.entries(changes)) {
    const kind = fields[field];
    if (!kind || mine === undefined) continue;
    if (sameValue(kind, current[field], mine)) plan.applied.push(field);
    else if (sameValue(kind, current[field], base[field])) {
      plan.patch[field] = mine;
      plan.applied.push(field);
    } else plan.conflicts.push({ field, mine, theirs: current[field] ?? null, base: base[field] ?? null });
  }
  return plan;
}

/** The fields (among those the till sent) that changed on the server since the till saw them. */
export function planDelete(fields: Record<string, FieldKind>, current: Record<string, unknown>, base: Record<string, unknown>): string[] {
  return Object.entries(fields)
    .filter(([field, kind]) => field in base && !sameValue(kind, current[field], base[field]))
    .map(([field]) => field);
}

export interface EditStore {
  load(): Promise<(Record<string, unknown> & { updated_at: string }) | null>;
  /** Write the patch. A value the database refuses (unique key) comes back as `{ field, reason }`. */
  save(patch: Record<string, unknown>): Promise<"ok" | { field: string; reason: string }>;
  /** Look at the patch before writing (a category that no longer exists). null = fine. */
  check?(patch: Record<string, unknown>): Promise<{ field: string; reason: string } | null>;
  /** Move the row's updated_at so every till re-reads it (after a clash that changed nothing). */
  touch(): Promise<void>;
}
export type EditRun = { state: "missing" } | { state: "done"; plan: EditPlan; row: Record<string, unknown> };

export async function runEdit(store: EditStore, fields: Record<string, FieldKind>, changes: Record<string, unknown>, base: Record<string, unknown>): Promise<EditRun> {
  const blocked: FieldConflict[] = [];
  const remaining = { ...changes };
  for (let attempt = 0; attempt < 4; attempt++) {
    const row = await store.load();
    if (!row) return { state: "missing" };
    const plan = planEdit(fields, row, base, remaining);
    plan.conflicts.push(...blocked);
    if (Object.keys(plan.patch).length === 0) {
      if (plan.conflicts.length) await store.touch();
      return { state: "done", plan, row };
    }
    const refused = (await store.check?.(plan.patch)) ?? (await store.save(plan.patch));
    if (refused === "ok") return { state: "done", plan, row: { ...row, ...plan.patch } };
    // This one value cannot be stored: set it aside and try the others.
    blocked.push({ field: refused.field, mine: remaining[refused.field], theirs: row[refused.field] ?? null, base: base[refused.field] ?? null, reason: refused.reason });
    delete remaining[refused.field];
  }
  throw new Error("edit_not_settled");
}

/** What the live PATCH /pos/customers/{id} writes: blank to null, name trimmed, limit rounded. */
export function normalizeCustomerFields(f: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof f.name === "string") out.name = f.name.trim();
  for (const key of ["phone", "email", "address"] as const) {
    if (f[key] !== undefined) out[key] = blankToNull(f[key] as string | null);
  }
  if (f.credit_limit !== undefined) out.credit_limit = f.credit_limit === null ? null : round2(Number(f.credit_limit));
  return out;
}

// ─── Outcomes ────────────────────────────────────────────────────────────
/** An operation that cannot be recorded. It also goes to the review list, with what was lost. */
export function rejection(opKind: string, code: string, message: string, details: Record<string, unknown> = {}): OpOutcome {
  return {
    status: "rejected",
    code,
    error: message,
    issues: [{ kind: "op_rejected", severity: "rejected", details: { op_kind: opKind, reason: code, ...details } }],
  };
}

const outcome = (result: unknown, issues: OpIssue[]): OpOutcome => ({
  status: issues.some((i) => i.severity === "review") ? "review" : "applied",
  result,
  issues,
});

export interface CustomerCreateResult {
  customer_id: string;
  customer_name?: string;
  client_id?: string;
  created?: boolean;
  merged?: boolean;
  duplicate?: boolean;
  same_phone_as?: string | null;
  same_phone_name?: string | null;
}
export function customerCreateOutcome(r: CustomerCreateResult): OpOutcome {
  const result = { customer_id: r.customer_id, ...(r.client_id ? { client_id: r.client_id } : {}) };
  if (r.duplicate) return outcome(result, []);
  const issues: OpIssue[] = [];
  if (r.merged) issues.push({ kind: "customer_merged", severity: "info", details: { client_id: r.client_id, customer_id: r.customer_id, name: r.customer_name ?? "" } });
  if (r.same_phone_as) {
    issues.push({ kind: "customer_same_phone", severity: "info", details: { customer_id: r.customer_id, name: r.customer_name ?? "", other_id: r.same_phone_as, other_name: r.same_phone_name ?? "" } });
  }
  return outcome(result, issues);
}

export interface PaymentResult {
  payment_id: string | null;
  customer_id: string;
  customer_name?: string;
  balance_before?: number;
  balance: number;
  duplicate: boolean;
  requested?: number;
  applied?: number;
  clamped?: boolean;
  nothing_to_forgive?: boolean;
}
export function paymentOutcome(r: PaymentResult, amount: number): OpOutcome {
  const result = { payment_id: r.payment_id, customer_id: r.customer_id, balance: r.balance };
  if (r.duplicate) return outcome(result, []);
  const issues: OpIssue[] = [];
  if (r.balance < 0) {
    issues.push({ kind: "balance_negative", severity: "review", details: { customer_id: r.customer_id, name: r.customer_name ?? "", amount, balance_before: r.balance_before ?? null, balance: r.balance } });
  }
  return outcome(result, issues);
}

export function writeOffOutcome(r: PaymentResult): OpOutcome {
  const result = { payment_id: r.payment_id, customer_id: r.customer_id, balance: r.balance, applied: r.applied ?? 0 };
  if (r.duplicate) return outcome(result, []);
  const issues: OpIssue[] = [];
  const who = { customer_id: r.customer_id, name: r.customer_name ?? "" };
  if (r.nothing_to_forgive) issues.push({ kind: "writeoff_not_needed", severity: "info", details: { ...who, asked: r.requested ?? 0 } });
  else if (r.clamped) issues.push({ kind: "writeoff_clamped", severity: "review", details: { ...who, asked: r.requested ?? 0, applied: r.applied ?? 0, balance_before: r.balance_before ?? null } });
  return outcome(result, issues);
}

export interface CategoryCreateResult {
  category_id: string;
  client_id?: string;
  created?: boolean;
  merged?: boolean;
  duplicate?: boolean;
}
export function categoryCreateOutcome(r: CategoryCreateResult, name: string): OpOutcome {
  const result = { category_id: r.category_id, ...(r.client_id ? { client_id: r.client_id } : {}) };
  if (r.duplicate || !r.merged) return outcome(result, []);
  return outcome(result, [{ kind: "category_merged", severity: "info", details: { client_id: r.client_id, category_id: r.category_id, name } }]);
}

/** What an edit did. `changes` are the till's values; a clash goes to the review list with both. */
export function editOutcome(entity: string, id: string, label: string, run: EditRun): OpOutcome {
  if (run.state === "missing") return rejection(`${entity}.update`, "not_found", "This record no longer exists.", { entity, id, label });
  const result = { applied: run.plan.applied };
  if (!run.plan.conflicts.length) return outcome(result, []);
  return outcome(result, [{ kind: "edit_conflict", severity: "review", details: { entity, id, label, fields: run.plan.conflicts } }]);
}

/** A delete that was not carried out (the row changed, or a business rule says no). */
export function deleteSkipped(entity: string, id: string, label: string, reason: "changed" | "has_balance" | "has_history" | "in_use", fields: string[] = []): OpOutcome {
  return outcome({ deleted: false, reason }, [{ kind: "delete_skipped", severity: "review", details: { entity, id, label, reason, fields } }]);
}
```

- [ ] **Step 4: Run, expect pass** — `npx tsx --test src/lib/pos-sync-money.test.ts` → 22 tests pass.

- [ ] **Step 5: Typecheck, commit**

```bash
npm run typecheck
git add -A && git commit -m "feat(pos-sync): rules for the daily-money operations (payloads, gates, field-by-field edits, review items)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 3: Customer operations (SERVER, test first for the shared code)

Seven handlers: `customer.create`, `.update`, `.delete`, `.payment`, `.writeoff`, `.payment.void`, `.remind`. Two things the live routes did inline (turning form values into columns; deciding whether a customer may be deleted) move into one shared file that **both** the routes and the handlers call, so there is one copy of the rule. The responses of the routes do not change.

**Files:**
- Create: `src/lib/pos-customer-write.ts`, `src/lib/pos-customer-write.test.ts`, `src/lib/pos-sync-aliases.ts`, `src/lib/pos-sync-money-handlers.ts`
- Modify: `src/routes/pos/customers/crud.ts`, `src/lib/pos-sync-handlers.ts`

- [ ] **Step 1: Failing test** — `src/lib/pos-customer-write.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { phoneKeyOf } from "./pos-customer-write";

describe("phoneKeyOf", () => {
  it("is the last 9 digits, however the phone is written", () => {
    assert.equal(phoneKeyOf("0550 12 34 56"), "550123456");
    assert.equal(phoneKeyOf("+213 550 12 34 56"), "550123456");
    assert.equal(phoneKeyOf("123"), "123");
  });
  it("is null for nothing", () => {
    assert.equal(phoneKeyOf(null), null);
    assert.equal(phoneKeyOf("abc"), null);
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-customer-write.test.ts` → `Cannot find module`.

- [ ] **Step 3: The shared code** — `src/lib/pos-customer-write.ts`

```ts
// The one place that turns customer form values into pos_customers columns and decides whether a
// customer may be deleted. Used by the online routes (routes/pos/customers/crud.ts) and by the
// offline operations (pos-sync-money-handlers.ts), so both apply the same rules.
import { findBlinkUserId } from "../routes/pos/customers/shared";
import { blankToNull, round2 } from "./pos-customers";
import { supabaseAdmin } from "./supabase";

export interface CustomerFields {
  name?: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  credit_limit?: number | null;
}

/** Stored beside the phone: its last 9 digits (null when there are none). */
export const phoneKeyOf = (phone: string | null): string | null => (phone ? phone.replace(/\D/g, "").slice(-9) || null : null);

/** The columns to write for the fields given (a field left out is left alone). */
export async function customerColumns(f: CustomerFields): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  if (f.name !== undefined) out.name = f.name;
  if (f.email !== undefined) out.email = blankToNull(f.email);
  if (f.address !== undefined) out.address = blankToNull(f.address);
  if (f.credit_limit !== undefined) out.credit_limit = f.credit_limit === null ? null : round2(f.credit_limit);
  if (f.phone !== undefined) {
    const phone = blankToNull(f.phone);
    out.phone = phone;
    out.phone_key = phoneKeyOf(phone);
    out.blink_user_id = await findBlinkUserId(phone);
  }
  return out;
}

export type DeleteVerdict = { ok: true } | { ok: false; code: "not_found" | "has_balance" | "has_history"; message: string };

/** May this customer be deleted? Same checks as DELETE /pos/customers/{id}. */
export async function customerDeleteVerdict(storeId: string, id: string): Promise<DeleteVerdict> {
  const { data: customer } = await supabaseAdmin.from("pos_customers").select("id, balance").eq("id", id).eq("store_id", storeId).maybeSingle();
  if (!customer) return { ok: false, code: "not_found", message: "Customer not found or access denied." };
  if (round2(Number(customer.balance ?? 0)) !== 0) {
    return { ok: false, code: "has_balance", message: "Cannot delete customer with an outstanding balance." };
  }
  // Sales / repairs would be orphaned (their FK is set-null) — keep the history attached instead.
  const [sales, repairs] = await Promise.all([
    supabaseAdmin.from("pos_sales").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("customer_id", id),
    supabaseAdmin.from("pos_repair_jobs").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("customer_id", id),
  ]);
  if ((sales.count ?? 0) > 0 || (repairs.count ?? 0) > 0) {
    return { ok: false, code: "has_history", message: "Cannot delete customer with existing sales." };
  }
  return { ok: true };
}
```

- [ ] **Step 4: The live routes call it** — `src/routes/pos/customers/crud.ts`. Add `import { customerColumns, customerDeleteVerdict } from "../../../lib/pos-customer-write";`.

(a) POST: replace

```ts
  const phone = blankToNull(body.phone);
  const { data, error } = await supabaseAdmin
    .from("pos_customers")
    .insert({
      store_id: storeId,
      name: body.name,
      phone,
      phone_key: phone ? phone.replace(/\D/g, "").slice(-9) || null : null,
      email: blankToNull(body.email),
      address: blankToNull(body.address),
      credit_limit: body.credit_limit == null ? null : round2(body.credit_limit),
      blink_user_id: await findBlinkUserId(phone),
    })
    .select(CUSTOMER_COLUMNS)
    .single();
```
with
```ts
  const { data, error } = await supabaseAdmin
    .from("pos_customers")
    .insert({
      store_id: storeId,
      ...(await customerColumns({
        name: body.name,
        phone: body.phone ?? null,
        email: body.email ?? null,
        address: body.address ?? null,
        credit_limit: body.credit_limit ?? null,
      })),
    })
    .select(CUSTOMER_COLUMNS)
    .single();
```

(b) PATCH: replace the block from `const patch: Record<string, unknown> = {};` through the closing `}` of `if (body.phone !== undefined) { … }` (keep the comment line above it) with
```ts
  const patch = await customerColumns(body);
```

(c) DELETE: replace from `const { data: customer } = await supabaseAdmin` (the one selecting `"id, balance"`) through the `has_history` `return c.json(...)` and its closing `}` with
```ts
  const verdict = await customerDeleteVerdict(storeId, id);
  if (!verdict.ok) {
    return verdict.code === "not_found" ? c.json(NOT_FOUND, 404) : c.json({ error: verdict.message, code: verdict.code }, 400);
  }
```
Keep the following `const { error } = await supabaseAdmin.from("pos_customers").delete()…` line. Remove the imports that became unused (`blankToNull`, `findBlinkUserId`) — `npm run typecheck` and `npx eslint src/routes/pos/customers/crud.ts` show which. Read the diff once: every response (status, body, code) must be exactly as before.

- [ ] **Step 5: Aliases** — `src/lib/pos-sync-aliases.ts`

```ts
// A client id the server merged into an existing row (pos_sync_aliases): later operations that still
// name the client id are pointed at the real row.
import { supabaseAdmin } from "./supabase";

export type AliasEntity = "customer" | "expense_category" | "income_category";

export async function resolveAlias(storeId: string, entity: AliasEntity, id: string): Promise<string> {
  const { data, error } = await supabaseAdmin
    .from("pos_sync_aliases")
    .select("server_id")
    .eq("store_id", storeId)
    .eq("entity", entity)
    .eq("client_id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.server_id as string | undefined) ?? id;
}
```

- [ ] **Step 6: The handlers** — `src/lib/pos-sync-money-handlers.ts`

```ts
// Blink POS offline sync — the "daily money" operations. Each calls the same code as its online endpoint:
// the customer rules of pos-customer-write.ts, the SQL functions of 20261129121030_pos_customers.sql
// (void) and 20261208120000_pos_offline_money.sql (client-id variants), and the finance helpers of
// routes/pos/finance/shared.ts. The rules that need no database are in pos-sync-money.ts.
import type { z } from "zod";
import { CUSTOMER_COLUMNS, mapRpcError } from "../routes/pos/customers/shared";
import { isUnique } from "../routes/pos/finance/shared";
import { customerColumns, customerDeleteVerdict, type CustomerFields } from "./pos-customer-write";
import type { OpContext, OpHandler, OpOutcome } from "./pos-sync";
import { resolveAlias } from "./pos-sync-aliases";
import {
  CUSTOMER_FIELDS,
  canDo,
  customerCreateOutcome,
  customerCreatePayload,
  customerDeletePayload,
  customerPaymentPayload,
  customerRemindPayload,
  customerUpdatePayload,
  customerVoidPayload,
  customerWriteOffPayload,
  deleteSkipped,
  editOutcome,
  normalizeCustomerFields,
  paymentOutcome,
  planDelete,
  rejection,
  runEdit,
  writeOffOutcome,
  type CustomerCreateResult,
  type EditStore,
  type PaymentResult,
} from "./pos-sync-money";
import { supabaseAdmin } from "./supabase";

// ─── Helpers shared with the finance handlers ───────────────────────────
export type Parsed<T> = { ok: true; data: T } | { ok: false; out: OpOutcome };

export function parse<S extends z.ZodTypeAny>(schema: S, payload: unknown): Parsed<z.infer<S>> {
  const r = schema.safeParse(payload);
  if (r.success) return { ok: true, data: r.data };
  return { ok: false, out: { status: "rejected", code: "invalid_payload", error: r.error.issues[0]?.message ?? "Invalid record." } };
}

/** null = allowed. A refused staff role is recorded in the review list (the owner sees what was attempted). */
export function gate(kind: string, ctx: OpContext): OpOutcome | null {
  return canDo(kind, ctx.staffRole) ? null : rejection(kind, "pos_role_denied", "This staff member is not allowed to do this.");
}

const RPC_CODES = new Set([
  "customer_not_found",
  "payment_not_found",
  "already_voided",
  "amount_exceeds_balance",
  "reason_required",
  "invalid_amount",
  "id_conflict",
  "invalid_type",
]);

/** A SQL function's 'code[:detail]' error as a final refusal; null = not one of ours (retry later). */
export function rpcFailure(message: string | undefined | null): { code: string; message: string } | null {
  const code = (message ?? "").split(":")[0];
  if (!RPC_CODES.has(code)) return null;
  const mapped = mapRpcError(message ?? "");
  return { code, message: mapped.body.code === "rpc_failed" ? code : mapped.body.error };
}

/** The database refused: final if we know why (rejected + review item), else throw so the till retries. */
export function failed(kind: string, message: string | undefined | null, details: Record<string, unknown> = {}): OpOutcome {
  const known = rpcFailure(message);
  if (known) return rejection(kind, known.code, known.message, details);
  throw new Error(message ?? `${kind}: the database returned nothing`);
}

type Row = Record<string, unknown> & { updated_at: string };

// ─── Customers ───────────────────────────────────────────────────────────
const customerHandlers: Record<string, OpHandler> = {
  /** A customer made on a till. Merged into an existing one by email, or by phone + name (see the migration). */
  "customer.create": async (ctx, payload) => {
    const denied = gate("customer.create", ctx);
    if (denied) return denied;
    const parsed = parse(customerCreatePayload, payload);
    if (!parsed.ok) return parsed.out;
    const p = parsed.data;
    const cols = await customerColumns({ name: p.name, phone: p.phone ?? null, email: p.email ?? null, address: p.address ?? null, credit_limit: p.credit_limit ?? null });
    const { data, error } = await supabaseAdmin.rpc("pos_customer_create_offline", {
      p_store_id: ctx.storeId,
      p_customer_id: p.customer_id,
      p_name: cols.name,
      p_phone: cols.phone,
      p_email: cols.email,
      p_address: cols.address,
      p_credit_limit: cols.credit_limit,
      p_blink_user_id: cols.blink_user_id,
    });
    if (error || !data) return failed("customer.create", error?.message, { name: p.name });
    return customerCreateOutcome(data as CustomerCreateResult);
  },

  /** Field by field: a field is applied only if the server still has what the till saw (`base`). */
  "customer.update": async (ctx, payload) => {
    const denied = gate("customer.update", ctx);
    if (denied) return denied;
    const parsed = parse(customerUpdatePayload, payload);
    if (!parsed.ok) return parsed.out;
    const id = await resolveAlias(ctx.storeId, "customer", parsed.data.customer_id);
    const store: EditStore = {
      load: async () => {
        const { data, error } = await supabaseAdmin.from("pos_customers").select(CUSTOMER_COLUMNS).eq("id", id).eq("store_id", ctx.storeId).maybeSingle();
        if (error) throw new Error(error.message);
        return (data as Row | null) ?? null;
      },
      save: async (patch) => {
        const { error } = await supabaseAdmin
          .from("pos_customers")
          .update(await customerColumns(patch as CustomerFields))
          .eq("id", id)
          .eq("store_id", ctx.storeId);
        if (isUnique(error)) return { field: "email", reason: "email_taken" };
        if (error) throw new Error(error.message);
        return "ok";
      },
      touch: async () => {
        await supabaseAdmin.from("pos_customers").update({ updated_at: new Date().toISOString() }).eq("id", id).eq("store_id", ctx.storeId);
      },
    };
    const run = await runEdit(store, CUSTOMER_FIELDS, normalizeCustomerFields(parsed.data.changes), normalizeCustomerFields(parsed.data.base));
    return editOutcome("customer", id, run.state === "done" ? String(run.row.name ?? "") : "", run);
  },

  /** Only if nothing changed and the live rules allow it (no balance, no sales, no repairs). */
  "customer.delete": async (ctx, payload) => {
    const denied = gate("customer.delete", ctx);
    if (denied) return denied;
    const parsed = parse(customerDeletePayload, payload);
    if (!parsed.ok) return parsed.out;
    const id = await resolveAlias(ctx.storeId, "customer", parsed.data.customer_id);
    const { data: row, error } = await supabaseAdmin.from("pos_customers").select(CUSTOMER_COLUMNS).eq("id", id).eq("store_id", ctx.storeId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return { status: "applied", result: { deleted: false, already_gone: true } };
    const label = String((row as Row).name ?? "");
    const changed = planDelete(CUSTOMER_FIELDS, row as Row, normalizeCustomerFields(parsed.data.base));
    if (changed.length) return deleteSkipped("customer", id, label, "changed", changed);
    const verdict = await customerDeleteVerdict(ctx.storeId, id);
    if (!verdict.ok) {
      return verdict.code === "not_found" ? { status: "applied", result: { deleted: false, already_gone: true } } : deleteSkipped("customer", id, label, verdict.code);
    }
    const del = await supabaseAdmin.from("pos_customers").delete().eq("id", id).eq("store_id", ctx.storeId);
    if (del.error) throw new Error(del.error.message);
    return { status: "applied", result: { deleted: true } };
  },

  /** Money received. Always recorded; a balance below zero is flagged. */
  "customer.payment": async (ctx, payload) => {
    const denied = gate("customer.payment", ctx);
    if (denied) return denied;
    const parsed = parse(customerPaymentPayload, payload);
    if (!parsed.ok) return parsed.out;
    const p = parsed.data;
    const customerId = await resolveAlias(ctx.storeId, "customer", p.customer_id);
    const { data, error } = await supabaseAdmin.rpc("pos_record_customer_payment_offline", {
      p_store_id: ctx.storeId,
      p_customer_id: customerId,
      p_payment_id: p.payment_id,
      p_amount: p.amount,
      p_notes: p.notes ?? null,
      p_occurred_at: ctx.occurredAt,
      p_staff_id: ctx.staffId,
      p_actor_user_id: ctx.actorUserId,
    });
    if (error || !data) return failed("customer.payment", error?.message, { amount: p.amount, customer_id: customerId });
    return paymentOutcome(data as PaymentResult, p.amount);
  },

  /** Debt forgiven: owner, manager, repair. Clamped to what is still owed. */
  "customer.writeoff": async (ctx, payload) => {
    const denied = gate("customer.writeoff", ctx);
    if (denied) return denied;
    const parsed = parse(customerWriteOffPayload, payload);
    if (!parsed.ok) return parsed.out;
    const p = parsed.data;
    const customerId = await resolveAlias(ctx.storeId, "customer", p.customer_id);
    const { data, error } = await supabaseAdmin.rpc("pos_write_off_customer_debt_offline", {
      p_store_id: ctx.storeId,
      p_customer_id: customerId,
      p_payment_id: p.payment_id,
      p_amount: p.amount,
      p_reason: p.reason,
      p_occurred_at: ctx.occurredAt,
      p_staff_id: ctx.staffId,
      p_actor_user_id: ctx.actorUserId,
    });
    if (error || !data) return failed("customer.writeoff", error?.message, { amount: p.amount, customer_id: customerId });
    return writeOffOutcome(data as PaymentResult);
  },

  /** Void a payment or write-off with the live function; voiding twice is a success. */
  "customer.payment.void": async (ctx, payload) => {
    const denied = gate("customer.payment.void", ctx);
    if (denied) return denied;
    const parsed = parse(customerVoidPayload, payload);
    if (!parsed.ok) return parsed.out;
    const p = parsed.data;
    const { data, error } = await supabaseAdmin.rpc("pos_void_customer_payment", {
      p_store_id: ctx.storeId,
      p_payment_id: p.payment_id,
      p_reason: p.reason,
      p_staff_id: ctx.staffId,
      p_actor_user_id: ctx.actorUserId,
    });
    if (error?.message?.startsWith("already_voided")) return { status: "applied", result: { already_voided: true } };
    if (error || !data) return failed("customer.payment.void", error?.message, { payment_id: p.payment_id });
    const row = (Array.isArray(data) ? data[0] : data) as { customer_id: string; balance: number };
    return { status: "applied", result: { customer_id: row.customer_id, balance: Number(row.balance) } };
  },

  /** "Reminded on …": the latest time wins. Sending the message is online-only and happens on the till. */
  "customer.remind": async (ctx, payload) => {
    const denied = gate("customer.remind", ctx);
    if (denied) return denied;
    const parsed = parse(customerRemindPayload, payload);
    if (!parsed.ok) return parsed.out;
    const id = await resolveAlias(ctx.storeId, "customer", parsed.data.customer_id);
    const { error } = await supabaseAdmin
      .from("pos_customers")
      .update({ last_reminded_at: ctx.occurredAt })
      .eq("id", id)
      .eq("store_id", ctx.storeId)
      .or(`last_reminded_at.is.null,last_reminded_at.lt.${ctx.occurredAt}`);
    if (error) throw new Error(error.message);
    return { status: "applied", result: { customer_id: id } };
  },
};

export const MONEY_HANDLERS: Record<string, OpHandler> = { ...customerHandlers };
```

- [ ] **Step 7: Register them, and point `sale.create` at the real customer** — `src/lib/pos-sync-handlers.ts`: add `import { MONEY_HANDLERS } from "./pos-sync-money-handlers";` and `import { resolveAlias } from "./pos-sync-aliases";`; as the last entry of `SYNC_HANDLERS` add `...MONEY_HANDLERS,`. In the `"sale.create"` handler replace

```ts
      p_customer_id: p.payment_type === "credit" ? (p.customer_id ?? null) : null,
```
with
```ts
      // A customer made on a till and merged into an existing one is found through its alias.
      p_customer_id: p.payment_type === "credit" && p.customer_id ? await resolveAlias(ctx.storeId, "customer", p.customer_id) : null,
```

- [ ] **Step 8: Run, typecheck, commit**

```bash
npx tsx --test src/lib/pos-customer-write.test.ts && npm run typecheck && npm test
npx eslint src/routes/pos/customers/crud.ts src/lib/pos-customer-write.ts src/lib/pos-sync-money-handlers.ts
git add -A && git commit -m "feat(pos-sync): customer operations; shared customer write rules; sale.create follows merged customers

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: 2 tests pass; typecheck and the full suite green. (Run them with the dummy env variables of the ground rules exported.)

---

## Task 4: Expense, income and category operations (SERVER, test first for the registry)

Nine handlers: `expense.create|update|delete`, `income.create|update|delete` (one factory, two configurations) and `finance_category.create|update|delete` (`type: "expense" | "income"`). Expenses and income are facts: always recorded. Insert with the client id; the live helpers (`canonicalPersonName`, `loadPeople`, `categoryInStore`, `toIso`, `round2`) are reused as they are.

**Files:**
- Create: `src/lib/pos-sync-money-handlers.test.ts`
- Modify: `src/lib/pos-sync-money-handlers.ts`

- [ ] **Step 1: Failing test** — `src/lib/pos-sync-money-handlers.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MONEY_HANDLERS } from "./pos-sync-money-handlers";
import { canDo } from "./pos-sync-money";

const KINDS = [
  "customer.create", "customer.update", "customer.delete", "customer.payment", "customer.writeoff", "customer.payment.void", "customer.remind",
  "expense.create", "expense.update", "expense.delete", "income.create", "income.update", "income.delete",
  "finance_category.create", "finance_category.update", "finance_category.delete",
];
const ctx = (staffRole: "manager" | "cashier" | "repair" | null) => ({
  storeId: "s", deviceId: "d", staffId: staffRole ? "staff" : null, staffRole, actorUserId: "u", opId: "o", occurredAt: "2026-12-06T10:00:00.000Z",
});

describe("money handlers", () => {
  it("registers every operation, and every one has a role gate", () => {
    assert.deepEqual(Object.keys(MONEY_HANDLERS).sort(), [...KINDS].sort());
    for (const k of KINDS) assert.equal(canDo(k, null), true, `${k} must be allowed for the owner`);
  });
  it("refuses a role that may not do it before touching anything, and tells the review list", async () => {
    const out = await MONEY_HANDLERS["expense.create"](ctx("cashier"), {});
    assert.equal(out.status, "rejected");
    assert.equal(out.code, "pos_role_denied");
    assert.equal(out.issues?.[0].kind, "op_rejected");
    assert.equal((await MONEY_HANDLERS["customer.writeoff"](ctx("cashier"), {})).code, "pos_role_denied");
    assert.equal((await MONEY_HANDLERS["expense.delete"](ctx("repair"), {})).code, "pos_role_denied");
  });
  it("refuses a malformed payload", async () => {
    const out = await MONEY_HANDLERS["customer.payment"](ctx("cashier"), { amount: -1 });
    assert.equal(out.status, "rejected");
    assert.equal(out.code, "invalid_payload");
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync-money-handlers.test.ts` → the registry has only the seven customer kinds.

- [ ] **Step 3: Implement** — in `src/lib/pos-sync-money-handlers.ts`. Add to the imports:

```ts
import { canonicalPersonName } from "./pos-finance";
import { categoryInStore, isForeignKey, loadPeople, round2, toIso } from "../routes/pos/finance/shared";
```
and to the `./pos-sync-money` import list: `CATEGORY_FIELDS, EXPENSE_FIELDS, INCOME_FIELDS, categoryCreateOutcome, categoryCreatePayload, categoryDeletePayload, categoryUpdatePayload, expenseCreatePayload, expenseDeletePayload, expenseUpdatePayload, incomeCreatePayload, incomeDeletePayload, incomeUpdatePayload, type FieldKind`. (Change the existing `isUnique` import to come from the same finance `shared` line.)

Replace the last line (`export const MONEY_HANDLERS … = { ...customerHandlers };`) with:

```ts
// ─── Expenses and income (one shape, two tables) ────────────────────────
interface EntryCfg {
  type: "expense" | "income";
  table: "pos_expenses" | "pos_capital_entries";
  categoryTable: "pos_expense_categories" | "pos_income_categories";
  aliasEntity: "expense_category" | "income_category";
  idKey: "expense_id" | "income_id";
  textKey: "description" | "details";
  dateKey: "expense_date" | "entry_date";
  /** The column that holds the category id. */
  categoryCol: "category_id" | "income_category_id";
  fields: Record<string, FieldKind>;
  create: z.ZodTypeAny;
  update: z.ZodTypeAny;
  remove: z.ZodTypeAny;
}

const EXPENSE_CFG: EntryCfg = {
  type: "expense",
  table: "pos_expenses",
  categoryTable: "pos_expense_categories",
  aliasEntity: "expense_category",
  idKey: "expense_id",
  textKey: "description",
  dateKey: "expense_date",
  categoryCol: "category_id",
  fields: EXPENSE_FIELDS,
  create: expenseCreatePayload,
  update: expenseUpdatePayload,
  remove: expenseDeletePayload,
};
const INCOME_CFG: EntryCfg = {
  type: "income",
  table: "pos_capital_entries",
  categoryTable: "pos_income_categories",
  aliasEntity: "income_category",
  idKey: "income_id",
  textKey: "details",
  dateKey: "entry_date",
  categoryCol: "income_category_id",
  fields: INCOME_FIELDS,
  create: incomeCreatePayload,
  update: incomeUpdatePayload,
  remove: incomeDeletePayload,
};

/** A category id the till made may have been merged into another: follow the alias. */
async function withCategoryAlias(ctx: OpContext, cfg: EntryCfg, values: Record<string, unknown>): Promise<Record<string, unknown>> {
  return typeof values.category_id === "string"
    ? { ...values, category_id: await resolveAlias(ctx.storeId, cfg.aliasEntity, values.category_id) }
    : values;
}

/** The row as the edit rules see it: the category under its field name. */
const asFields = (cfg: EntryCfg, row: Record<string, unknown>): Row => ({ ...row, category_id: row[cfg.categoryCol] }) as Row;

function entryHandlers(cfg: EntryCfg): Record<string, OpHandler> {
  const selectCols = `id, ${cfg.categoryCol}, ${cfg.textKey}, amount, ${cfg.dateKey}, person_name, updated_at`;

  const load = async (ctx: OpContext, id: string): Promise<Row | null> => {
    const { data, error } = await supabaseAdmin.from(cfg.table).select(selectCols).eq("id", id).eq("store_id", ctx.storeId).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? asFields(cfg, data as unknown as Record<string, unknown>) : null;
  };

  return {
    /** Always recorded (a fact), unless its category is gone. */
    [`${cfg.type}.create`]: async (ctx, payload) => {
      const kind = `${cfg.type}.create`;
      const denied = gate(kind, ctx);
      if (denied) return denied;
      const parsed = parse(cfg.create, payload);
      if (!parsed.ok) return parsed.out;
      const p = parsed.data as Record<string, any>;
      const id = p[cfg.idKey] as string;
      const categoryId = await resolveAlias(ctx.storeId, cfg.aliasEntity, p.category_id);
      if (!(await categoryInStore(cfg.categoryTable, ctx.storeId, categoryId))) {
        return rejection(kind, "category_not_found", "Category not found or access denied.", { amount: p.amount, text: p[cfg.textKey], date: p[cfg.dateKey] });
      }
      const { error } = await supabaseAdmin.from(cfg.table).insert({
        id,
        store_id: ctx.storeId,
        [cfg.categoryCol]: categoryId,
        [cfg.textKey]: p[cfg.textKey],
        amount: round2(p.amount),
        [cfg.dateKey]: toIso(p[cfg.dateKey]),
        person_name: canonicalPersonName(await loadPeople(ctx.storeId), p.person_name),
        staff_id: ctx.staffId,
        actor_user_id: ctx.actorUserId,
      });
      if (error?.code === "23505") {
        // The same id again: ours (a repeat) or another store's (refuse).
        const { data } = await supabaseAdmin.from(cfg.table).select("store_id").eq("id", id).maybeSingle();
        return data?.store_id === ctx.storeId
          ? { status: "applied", result: { id, duplicate: true } }
          : rejection(kind, "id_conflict", "This record id is already used.", {});
      }
      if (error) throw new Error(error.message);
      return { status: "applied", result: { id } };
    },

    [`${cfg.type}.update`]: async (ctx, payload) => {
      const kind = `${cfg.type}.update`;
      const denied = gate(kind, ctx);
      if (denied) return denied;
      const parsed = parse(cfg.update, payload);
      if (!parsed.ok) return parsed.out;
      const p = parsed.data as Record<string, any>;
      const id = p[cfg.idKey] as string;
      const store: EditStore = {
        load: () => load(ctx, id),
        check: async (patch) =>
          typeof patch.category_id === "string" && !(await categoryInStore(cfg.categoryTable, ctx.storeId, patch.category_id))
            ? { field: "category_id", reason: "category_missing" }
            : null,
        save: async (patch) => {
          const dbPatch: Record<string, unknown> = {};
          for (const [field, value] of Object.entries(patch)) {
            if (field === "category_id") dbPatch[cfg.categoryCol] = value;
            else if (field === "amount") dbPatch.amount = round2(Number(value));
            else if (field === cfg.dateKey) dbPatch[field] = toIso(String(value));
            else if (field === "person_name") dbPatch.person_name = canonicalPersonName(await loadPeople(ctx.storeId), String(value));
            else dbPatch[field] = value;
          }
          const { error } = await supabaseAdmin.from(cfg.table).update(dbPatch).eq("id", id).eq("store_id", ctx.storeId);
          if (error) throw new Error(error.message);
          return "ok";
        },
        touch: async () => {
          await supabaseAdmin.from(cfg.table).update({ updated_at: new Date().toISOString() }).eq("id", id).eq("store_id", ctx.storeId);
        },
      };
      const run = await runEdit(store, cfg.fields, await withCategoryAlias(ctx, cfg, p.changes), await withCategoryAlias(ctx, cfg, p.base));
      if (run.state === "done") {
        // Show category names, not ids, in the review item.
        const clash = run.plan.conflicts.find((c) => c.field === "category_id");
        if (clash) {
          const { data } = await supabaseAdmin.from(cfg.categoryTable).select("id, name").eq("store_id", ctx.storeId).in("id", [clash.mine, clash.theirs].filter((v): v is string => typeof v === "string"));
          const name = new Map((data ?? []).map((c) => [c.id as string, c.name as string]));
          clash.mine_label = name.get(String(clash.mine));
          clash.theirs_label = name.get(String(clash.theirs));
        }
      }
      return editOutcome(cfg.type, id, run.state === "done" ? String(run.row[cfg.textKey] ?? "") : "", run);
    },

    /** Only if the row is as the till saw it. */
    [`${cfg.type}.delete`]: async (ctx, payload) => {
      const kind = `${cfg.type}.delete`;
      const denied = gate(kind, ctx);
      if (denied) return denied;
      const parsed = parse(cfg.remove, payload);
      if (!parsed.ok) return parsed.out;
      const p = parsed.data as Record<string, any>;
      const id = p[cfg.idKey] as string;
      const row = await load(ctx, id);
      if (!row) return { status: "applied", result: { deleted: false, already_gone: true } };
      const label = String(row[cfg.textKey] ?? "");
      const changed = planDelete(cfg.fields, row, await withCategoryAlias(ctx, cfg, p.base));
      if (changed.length) return deleteSkipped(cfg.type, id, label, "changed", changed);
      const del = await supabaseAdmin.from(cfg.table).delete().eq("id", id).eq("store_id", ctx.storeId);
      if (del.error) throw new Error(del.error.message);
      return { status: "applied", result: { deleted: true } };
    },
  };
}

// ─── Categories ──────────────────────────────────────────────────────────
const categoryTable = (type: "expense" | "income") => (type === "expense" ? "pos_expense_categories" : "pos_income_categories");
const categoryEntity = (type: "expense" | "income") => (type === "expense" ? "expense_category" : "income_category");

const categoryHandlers: Record<string, OpHandler> = {
  /** A name that already exists is merged into it (the till's id becomes an alias). */
  "finance_category.create": async (ctx, payload) => {
    const denied = gate("finance_category.create", ctx);
    if (denied) return denied;
    const parsed = parse(categoryCreatePayload, payload);
    if (!parsed.ok) return parsed.out;
    const p = parsed.data;
    const { data, error } = await supabaseAdmin.rpc("pos_finance_category_create_offline", {
      p_store_id: ctx.storeId,
      p_type: p.type,
      p_category_id: p.category_id,
      p_name: p.name,
    });
    if (error || !data) return failed("finance_category.create", error?.message, { name: p.name });
    return categoryCreateOutcome(data as CategoryCreateResult, p.name);
  },

  "finance_category.update": async (ctx, payload) => {
    const denied = gate("finance_category.update", ctx);
    if (denied) return denied;
    const parsed = parse(categoryUpdatePayload, payload);
    if (!parsed.ok) return parsed.out;
    const p = parsed.data;
    const table = categoryTable(p.type);
    const id = await resolveAlias(ctx.storeId, categoryEntity(p.type), p.category_id);
    const store: EditStore = {
      load: async () => {
        const { data, error } = await supabaseAdmin.from(table).select("id, name, updated_at").eq("id", id).eq("store_id", ctx.storeId).maybeSingle();
        if (error) throw new Error(error.message);
        return (data as Row | null) ?? null;
      },
      save: async (patch) => {
        const { error } = await supabaseAdmin.from(table).update({ name: patch.name }).eq("id", id).eq("store_id", ctx.storeId);
        if (isUnique(error)) return { field: "name", reason: "name_taken" };
        if (error) throw new Error(error.message);
        return "ok";
      },
      touch: async () => {
        await supabaseAdmin.from(table).update({ updated_at: new Date().toISOString() }).eq("id", id).eq("store_id", ctx.storeId);
      },
    };
    const run = await runEdit(store, CATEGORY_FIELDS, p.changes as Record<string, unknown>, p.base as Record<string, unknown>);
    return editOutcome(categoryEntity(p.type), id, run.state === "done" ? String(run.row.name ?? "") : "", run);
  },

  "finance_category.delete": async (ctx, payload) => {
    const denied = gate("finance_category.delete", ctx);
    if (denied) return denied;
    const parsed = parse(categoryDeletePayload, payload);
    if (!parsed.ok) return parsed.out;
    const p = parsed.data;
    const table = categoryTable(p.type);
    const entity = categoryEntity(p.type);
    const id = await resolveAlias(ctx.storeId, entity, p.category_id);
    const { data: row, error } = await supabaseAdmin.from(table).select("id, name").eq("id", id).eq("store_id", ctx.storeId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return { status: "applied", result: { deleted: false, already_gone: true } };
    const changed = planDelete(CATEGORY_FIELDS, row as Record<string, unknown>, p.base as Record<string, unknown>);
    if (changed.length) return deleteSkipped(entity, id, String(row.name), "changed", changed);
    const del = await supabaseAdmin.from(table).delete().eq("id", id).eq("store_id", ctx.storeId);
    if (isForeignKey(del.error)) return deleteSkipped(entity, id, String(row.name), "in_use");
    if (del.error) throw new Error(del.error.message);
    return { status: "applied", result: { deleted: true } };
  },
};

export const MONEY_HANDLERS: Record<string, OpHandler> = {
  ...customerHandlers,
  ...entryHandlers(EXPENSE_CFG),
  ...entryHandlers(INCOME_CFG),
  ...categoryHandlers,
};
```
Also add `type CategoryCreateResult` to the `./pos-sync-money` import list. Because the handlers use `any` for the payload fields only after the schema has checked them, add `// eslint-disable-next-line @typescript-eslint/no-explicit-any` above each `as Record<string, any>` if the linter complains.

- [ ] **Step 4: Run, expect pass; typecheck; commit**

```bash
npx tsx --test src/lib/pos-sync-money-handlers.test.ts && npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): expense, income and category operations

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: 3 tests pass.

---

## Task 5: Copy the daily-money data to the till (SERVER, test first)

The `customers` row gets the fields the screens show, and eight pull tables are added to the registry written in Stage 1A (`PULL_TABLES`, `PullTable`, `PULL_PAGE`, `nextPage`, `replace`, tombstones). Everything is paged by id like the other delta tables.

**Files:**
- Modify: `src/lib/pos-sync-pull.ts`, `src/lib/pos-sync-pull.test.ts`

- [ ] **Step 1: Failing tests** — add to `src/lib/pos-sync-pull.test.ts` (extend its import from `./pos-sync-pull` with `tillCustomerSaleRow, tillPaymentRow, tillRepairRow`):

```ts
describe("daily-money rows", () => {
  it("gives the till a payment with the names already resolved", () => {
    const row = tillPaymentRow(
      { id: "p1", customer_id: "c1", amount: "60.00", payment_date: "2026-12-05T10:00:00Z", notes: null, kind: "payment", voided_at: null, void_reason: null, staff_id: "s1", actor_user_id: null, voided_by_staff_id: null, voided_by_user_id: null, updated_at: "u" },
      (staffId) => (staffId === "s1" ? "Amine" : null)
    );
    assert.deepEqual(row, {
      id: "p1", customer_id: "c1", amount: 60, payment_date: "2026-12-05T10:00:00Z", notes: null, kind: "payment",
      voided_at: null, void_reason: null, recorded_by: "Amine", voided_by: null, updated_at: "u",
    });
  });

  it("keeps a customer sale's lines only inside the window", () => {
    const start = new Date("2026-09-07T00:00:00Z");
    const sale = (sale_date: string) => ({
      id: "s1", customer_id: "c1", receipt_no: "2-000001", sale_date, payment_type: "credit", total_amount: "100.00", discount: "0", amount_paid: "20",
      due_date: null, cancelled_at: null, updated_at: "u",
      pos_sale_items: [{ id: "i1", product_title: "Rice", quantity: "2.500", price: "40", discount: "0", store_products: { sale_unit: "kg" } }],
    });
    const recent = tillCustomerSaleRow(sale("2026-12-01T10:00:00Z"), start);
    assert.deepEqual(recent.items, [{ id: "i1", product_title: "Rice", unit: "kg", quantity: 2.5, price: 40, discount: 0 }]);
    assert.equal(recent.total_amount, 100);
    assert.deepEqual(tillCustomerSaleRow(sale("2026-06-01T10:00:00Z"), start).items, []);
  });

  it("gives the till a repair with its numbers as numbers", () => {
    assert.deepEqual(
      tillRepairRow({ id: "r1", customer_id: "c1", ticket_number: 7, device_model: "A12", status: "COLLECTED", final_cost: "50.00", credit_amount: "20", collected_at: null, due_date: null, created_at: "c", updated_at: "u", imei: "secret" }),
      { id: "r1", customer_id: "c1", ticket_number: 7, device_model: "A12", status: "COLLECTED", final_cost: 50, credit_amount: 20, collected_at: null, due_date: null, created_at: "c", updated_at: "u" }
    );
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync-pull.test.ts` → the three imports are missing.

- [ ] **Step 3: Implement** — `src/lib/pos-sync-pull.ts`.

(a) Imports: add `import { inChunks, resolveNames } from "../routes/pos/customers/shared";` and `import { round2 } from "./pos-customers";`.

(b) In the `customers` entry, replace

```ts
      let q = supabaseAdmin.from("pos_customers").select("id, name, phone, balance, credit_limit, updated_at").eq("store_id", storeId);
```
with
```ts
      let q = supabaseAdmin
        .from("pos_customers")
        .select("id, name, phone, email, address, balance, credit_limit, last_reminded_at, blink_user_id, created_at, updated_at")
        .eq("store_id", storeId);
```
(the `.map((c) => ({ ...c, balance: Number(...), credit_limit: ... }))` below it stays).

(c) Above `export const PULL_TABLES`, add:

```ts
const num = (v: unknown) => Number(v ?? 0);

/** Other customer sales are kept on the till for this long; credit sales are kept whatever their age (the statement needs them). */
export const CUSTOMER_SALES_WINDOW_DAYS = 90;
const windowStart = () => new Date(Date.now() - CUSTOMER_SALES_WINDOW_DAYS * 86_400_000);

type Namer = (staffId: string | null, userId: string | null) => string | null;

/** A pos_payments row as the customer detail page shows it (who took the money, by name). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function tillPaymentRow(p: any, nameOf: Namer) {
  return {
    id: p.id as string,
    customer_id: p.customer_id as string,
    amount: num(p.amount),
    payment_date: p.payment_date as string,
    notes: (p.notes ?? null) as string | null,
    kind: p.kind as "payment" | "write_off",
    voided_at: (p.voided_at ?? null) as string | null,
    void_reason: (p.void_reason ?? null) as string | null,
    recorded_by: nameOf(p.staff_id ?? null, p.actor_user_id ?? null),
    voided_by: p.voided_at ? nameOf(p.voided_by_staff_id ?? null, p.voided_by_user_id ?? null) : null,
    updated_at: p.updated_at as string,
  };
}

/** A sale of a customer. Lines only for sales inside the window; older credit sales carry the amounts only. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function tillCustomerSaleRow(s: any, start: Date) {
  const inWindow = Date.parse(s.sale_date) >= start.getTime();
  return {
    id: s.id as string,
    customer_id: s.customer_id as string,
    receipt_no: s.receipt_no as string,
    sale_date: s.sale_date as string,
    payment_type: s.payment_type as "cash" | "card" | "credit",
    total_amount: num(s.total_amount),
    discount: num(s.discount),
    amount_paid: num(s.amount_paid),
    due_date: (s.due_date ?? null) as string | null,
    cancelled_at: (s.cancelled_at ?? null) as string | null,
    updated_at: s.updated_at as string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    items: inWindow ? ((s.pos_sale_items ?? []) as any[]).map((i) => ({ id: i.id as string, product_title: i.product_title as string, unit: (i.store_products?.sale_unit ?? "each") as string, quantity: num(i.quantity), price: num(i.price), discount: num(i.discount) })) : [],
  };
}

/** The part of a repair job the customer page and the debts aging need (never the device passcode or IMEI). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function tillRepairRow(r: any) {
  return {
    id: r.id as string,
    customer_id: r.customer_id as string,
    ticket_number: Number(r.ticket_number),
    device_model: r.device_model as string,
    status: r.status as string,
    final_cost: r.final_cost == null ? null : num(r.final_cost),
    credit_amount: num(r.credit_amount),
    collected_at: (r.collected_at ?? null) as string | null,
    due_date: (r.due_date ?? null) as string | null,
    created_at: r.created_at as string,
    updated_at: r.updated_at as string,
  };
}

/** One delta table: rows of `table` changed since the cursor, paged by id, deletes from pos_tombstones. */
function deltaTable(spec: {
  name: string;
  table: string;
  columns: string;
  /** `false`: deletes of this table are not tracked (its rows are never deleted). */
  tombstones?: false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  filter?: (q: any) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  map?: (rows: any[]) => Record<string, unknown>[] | Promise<Record<string, unknown>[]>;
}): PullTable {
  return {
    name: spec.name,
    ...(spec.tombstones === false ? {} : { tombstones: spec.table }),
    async load({ storeId, since, after }) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q: any = supabaseAdmin.from(spec.table).select(spec.columns).eq("store_id", storeId);
      if (spec.filter) q = spec.filter(q);
      if (since) q = q.gte("updated_at", since);
      if (after) q = q.gt("id", after);
      const { data, error } = await q.order("id").limit(PULL_PAGE);
      if (error) throw new Error(error.message);
      const rows = data ?? [];
      return spec.map ? spec.map(rows) : rows;
    },
  };
}
```

(d) At the end of the `PULL_TABLES` array (after the `packs` entry) add:

```ts
  deltaTable({
    name: "customerPayments",
    table: "pos_payments",
    columns: "id, customer_id, amount, payment_date, notes, kind, voided_at, void_reason, staff_id, actor_user_id, voided_by_staff_id, voided_by_user_id, updated_at",
    async map(rows) {
      const nameOf = await resolveNames(rows.flatMap((r) => [r.staff_id, r.voided_by_staff_id]), rows.flatMap((r) => [r.actor_user_id, r.voided_by_user_id]));
      return rows.map((r) => tillPaymentRow(r, nameOf));
    },
  }),
  deltaTable({
    name: "customerSales",
    table: "pos_sales",
    tombstones: false,
    columns: "id, customer_id, receipt_no, sale_date, payment_type, total_amount, discount, amount_paid, due_date, cancelled_at, updated_at, pos_sale_items(id, product_title, quantity, price, discount, store_products(sale_unit))",
    filter: (q) => q.not("customer_id", "is", null).or(`payment_type.eq.credit,sale_date.gte.${windowStart().toISOString()}`),
    map: (rows) => rows.map((s) => tillCustomerSaleRow(s, windowStart())),
  }),
  deltaTable({
    name: "customerRepairs",
    table: "pos_repair_jobs",
    columns: "id, customer_id, ticket_number, device_model, status, final_cost, credit_amount, collected_at, due_date, created_at, updated_at",
    filter: (q) => q.not("customer_id", "is", null),
    map: (rows) => rows.map(tillRepairRow),
  }),
  deltaTable({
    name: "expenses",
    table: "pos_expenses",
    columns: "id, category_id, description, amount, expense_date, person_name, staff_id, created_at, updated_at",
    map: (rows) => rows.map((r) => ({ ...r, amount: num(r.amount) })),
  }),
  deltaTable({ name: "expenseCategories", table: "pos_expense_categories", columns: "id, name, created_at, updated_at" }),
  deltaTable({
    name: "income",
    table: "pos_capital_entries",
    columns: "id, category_id:income_category_id, details, amount, entry_date, person_name, staff_id, created_at, updated_at",
    map: (rows) => rows.map((r) => ({ ...r, amount: num(r.amount) })),
  }),
  deltaTable({ name: "incomeCategories", table: "pos_income_categories", columns: "id, name, created_at, updated_at" }),
  {
    // What the shop owes its suppliers, for the debts page. Stage 3 replaces it with the full supplier tables.
    name: "debtSuppliers",
    replace: true,
    async load({ storeId }) {
      const { data, error } = await supabaseAdmin
        .from("pos_suppliers")
        .select("id, name, phone, balance")
        .eq("store_id", storeId)
        .gt("balance", 0)
        .order("balance", { ascending: false })
        .limit(5000);
      if (error) throw new Error(error.message);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const suppliers = (data ?? []) as any[];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const payments = await inChunks<any>(suppliers.map((s) => s.id as string), (ids) =>
        supabaseAdmin
          .from("pos_supplier_payments")
          .select("supplier_id, payment_date")
          .eq("store_id", storeId)
          .in("supplier_id", ids)
          .order("payment_date", { ascending: false })
          .then((r) => r.data ?? [])
      );
      const last = new Map<string, string>();
      for (const p of payments) if (!last.has(p.supplier_id)) last.set(p.supplier_id, p.payment_date);
      return suppliers
        .filter((s) => round2(num(s.balance)) > 0)
        .map((s) => ({ id: s.id as string, name: s.name as string, phone: (s.phone ?? null) as string | null, balance: round2(num(s.balance)), last_payment_date: last.get(s.id) ?? null }));
    },
  },
```

(e) The tombstone query in `pullChanges` has `.limit(5000)`; PostgREST caps a response at the project's `max_rows` (1000 by default), so a till that was offline through more than 1000 deletes would miss some. Not changed here; see the self-review.

- [ ] **Step 4: Run, expect pass; typecheck; commit**

```bash
npx tsx --test src/lib/pos-sync-pull.test.ts && npm run typecheck && npm test && npm run openapi && git status --short openapi.json
git add -A && git commit -m "feat(pos-sync): daily-money tables copied to the till

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: the pull tests pass (the 1A ones plus 3); `git status` shows `openapi.json` unchanged (no route or schema changed in this stage).

**Hand-off to the user after Task 5:** apply `20261208120000_pos_offline_money.sql` to the cloud database and deploy (or run locally) the server before Task 16. POS Tasks 6–15 need neither.

---

## Task 6: Local tables v3 and the pull registry (POS, test first)

**Files:**
- Modify: `src/lib/offline/types.ts`, `src/lib/offline/db.ts`, `src/lib/offline/engine.ts`, `src/lib/offline/till-data.ts`, `src/lib/offline/__tests__/db.test.ts`, `src/lib/offline/__tests__/engine.test.ts`

- [ ] **Step 1: Failing tests**

Add to `src/lib/offline/__tests__/db.test.ts` (add `import Dexie from "dexie";` and `getMeta` to its imports from `@/lib/offline/db` if missing):

```ts
describe("database version 3", () => {
  it("forgets the pull cursor when it upgrades, so the wider rows and new tables are fetched; the queue stays", async () => {
    const old = new Dexie("blink-pos:upgrade-v3");
    old.version(1).stores({ outbox: "opId, seq, status, [status+seq]", meta: "key", staff: "id", settings: "id" });
    old.version(2).stores({ products: "id, *barcodes", customers: "id", packs: "id", sales: "id, saleDate" });
    await old.table("meta").put({ key: "cursor", value: "2026-12-06T10:00:00.000Z" });
    await old.table("meta").put({ key: "seq", value: 7 });
    old.close();

    const db = new PosLocalDb("upgrade-v3");
    expect(await getMeta(db, "cursor")).toBeUndefined();
    expect(await getMeta<number>(db, "seq")).toBe(7);
    expect(await db.customerPayments.count()).toBe(0);
    expect(await db.expenses.count()).toBe(0);
  });
});
```

Add to `src/lib/offline/__tests__/engine.test.ts` (inside the engine `describe`, using the file's `transport` and `emptyPull` helpers):

```ts
  it("writes the daily-money tables a pull sends", async () => {
    const t = transport({
      pull: async () => ({
        ...emptyPull,
        tables: {
          customerPayments: { rows: [{ id: "p1", customer_id: "c1", amount: 60 }], deleted: [], next: null, replace: false },
          expenses: { rows: [{ id: "e1", category_id: "k1", description: "Rent", amount: 100, expense_date: "2026-12-01T00:00:00Z" }], deleted: [], next: null, replace: false },
          expenseCategories: { rows: [{ id: "k1", name: "Rent" }], deleted: [], next: null, replace: false },
          debtSuppliers: { rows: [{ id: "s1", name: "Acme", balance: 5 }], deleted: [], next: null, replace: true },
        },
      }),
    });
    await db.debtSuppliers.put({ id: "old", name: "Gone", phone: null, balance: 1, last_payment_date: null });
    await new SyncEngine(db, t).syncOnce();
    expect((await db.customerPayments.toArray()).map((p) => p.id)).toEqual(["p1"]);
    expect((await db.expenses.toArray()).map((p) => p.id)).toEqual(["e1"]);
    expect((await db.expenseCategories.toArray()).map((p) => p.name)).toEqual(["Rent"]);
    expect((await db.debtSuppliers.toArray()).map((p) => p.id)).toEqual(["s1"]);
  });
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline` → type errors (`db.customerPayments` does not exist) / failing tests.

- [ ] **Step 3: Types** — `src/lib/offline/types.ts`. Replace the `LocalCustomer` interface with the wider one (the new fields are optional so rows pulled before this stage still type-check; mappers use `?? null`) and append the new row types:

```ts
export interface LocalCustomer {
  id: string;
  name: string;
  phone: string | null;
  email?: string | null;
  address?: string | null;
  balance: number;
  credit_limit: number | null;
  last_reminded_at?: string | null;
  blink_user_id?: string | null;
  created_at?: string;
  updated_at: string;
}

/** A debt payment or write-off, with the names already resolved by the server. */
export interface LocalCustomerPayment {
  id: string;
  customer_id: string;
  amount: number;
  payment_date: string;
  notes: string | null;
  kind: "payment" | "write_off";
  voided_at: string | null;
  void_reason: string | null;
  recorded_by: string | null;
  voided_by: string | null;
  updated_at: string;
}
/** A sale of a customer. Credit sales of any age; other sales for 90 days. `items` is empty outside that window. */
export interface LocalCustomerSale {
  id: string;
  customer_id: string;
  receipt_no: string;
  sale_date: string;
  payment_type: "cash" | "card" | "credit";
  total_amount: number;
  discount: number;
  amount_paid: number;
  due_date: string | null;
  cancelled_at: string | null;
  updated_at: string;
  items: { id: string; product_title: string; unit: string; quantity: number; price: number; discount: number }[];
}
export interface LocalCustomerRepair {
  id: string;
  customer_id: string;
  ticket_number: number;
  device_model: string;
  status: string;
  final_cost: number | null;
  credit_amount: number;
  collected_at: string | null;
  due_date: string | null;
  created_at: string;
  updated_at: string;
}
export interface LocalExpense {
  id: string;
  category_id: string;
  description: string;
  amount: number;
  expense_date: string;
  person_name: string | null;
  staff_id: string | null;
  created_at: string;
  updated_at: string;
}
export interface LocalIncome {
  id: string;
  category_id: string;
  details: string;
  amount: number;
  entry_date: string;
  person_name: string | null;
  staff_id: string | null;
  created_at: string;
  updated_at: string;
}
/** An expense category or an income category (two tables, one shape). */
export interface LocalFinanceCategory {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}
/** What the shop owes a supplier (only those with a balance). */
export interface LocalDebtSupplier {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  last_payment_date: string | null;
}
```

- [ ] **Step 4: Database v3** — `src/lib/offline/db.ts`: add `LocalCustomerPayment, LocalCustomerRepair, LocalCustomerSale, LocalDebtSupplier, LocalExpense, LocalFinanceCategory, LocalIncome` to the type import, then to the fields

```ts
  customerPayments!: Table<LocalCustomerPayment, string>;
  customerSales!: Table<LocalCustomerSale, string>;
  customerRepairs!: Table<LocalCustomerRepair, string>;
  expenses!: Table<LocalExpense, string>;
  expenseCategories!: Table<LocalFinanceCategory, string>;
  income!: Table<LocalIncome, string>;
  incomeCategories!: Table<LocalFinanceCategory, string>;
  debtSuppliers!: Table<LocalDebtSupplier, string>;
```
and after the `this.version(2)…` block in the constructor:

```ts
    // Stage 2: daily money. The upgrade forgets the pull cursor so the next sync is a full one and
    // fills the new tables and the wider customer rows; the queue (outbox, seq) is not touched.
    this.version(3)
      .stores({
        customerPayments: "id, customer_id",
        customerSales: "id, customer_id",
        customerRepairs: "id, customer_id",
        expenses: "id, expense_date",
        expenseCategories: "id",
        income: "id, entry_date",
        incomeCategories: "id",
        debtSuppliers: "id",
      })
      .upgrade((tx) => tx.table("meta").delete("cursor"));
```

- [ ] **Step 5: Pull registry** — `src/lib/offline/engine.ts`: in `pullTables` add after `packs: db.packs,`

```ts
  customerPayments: db.customerPayments,
  customerSales: db.customerSales,
  customerRepairs: db.customerRepairs,
  expenses: db.expenses,
  expenseCategories: db.expenseCategories,
  income: db.income,
  incomeCategories: db.incomeCategories,
  debtSuppliers: db.debtSuppliers,
```

- [ ] **Step 6: The till's customer picker reads the real fields** — `src/lib/offline/till-data.ts`, in `localToCustomer` replace

```ts
  return toCustomer({ ...c, email: null, address: null, last_reminded_at: null, blink_user_id: null, created_at: c.updated_at });
```
with
```ts
  return toCustomer({
    ...c,
    email: c.email ?? null,
    address: c.address ?? null,
    last_reminded_at: c.last_reminded_at ?? null,
    blink_user_id: c.blink_user_id ?? null,
    created_at: c.created_at ?? c.updated_at,
  });
```
(`customers/page`, the detail page and the payment sheet all read customers through this function.)

- [ ] **Step 7: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): local tables for daily money (v3, full re-pull on upgrade)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 7: Local models — ledger, statement, debts, finance, route id (POS, test first)

Pure functions that turn local rows into the view models the existing screens already use. The statement rule is the server's `buildStatement` ported line for line; the test reuses the server test's own vectors (`src/lib/pos-customers.test.ts` in blink-server), so a difference between the two shows up as a failing test.

**Files:**
- Create: `src/lib/offline/customer-ledger.ts`, `src/lib/offline/finance-data.ts`, `src/lib/offline/route-id.ts`, `src/hooks/use-route-id.ts`, `src/lib/offline/__tests__/customer-ledger.test.ts`, `src/lib/offline/__tests__/finance-data.test.ts`, `src/lib/offline/__tests__/route-id.test.ts`, `src/lib/__tests__/people-canonical.test.ts`
- Modify: `src/lib/people.ts`

- [ ] **Step 1: Failing tests**

`src/lib/offline/__tests__/route-id.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { routeIdFromPath } from "@/lib/offline/route-id";

describe("routeIdFromPath", () => {
  it("reads the id from the URL, not from the page that was cached", () => {
    expect(routeIdFromPath("/customers/abc", "/customers")).toBe("abc");
    expect(routeIdFromPath("/customers/abc/statement", "/customers")).toBe("abc");
    expect(routeIdFromPath("/customers/abc/", "/customers/")).toBe("abc");
    expect(routeIdFromPath("/customers/a%20b", "/customers")).toBe("a b");
  });
  it("is null on the list page or another section", () => {
    expect(routeIdFromPath("/customers", "/customers")).toBeNull();
    expect(routeIdFromPath("/debts/abc", "/customers")).toBeNull();
    expect(routeIdFromPath(null, "/customers")).toBeNull();
  });
});
```

`src/lib/__tests__/people-canonical.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { canonicalPersonName } from "../people";

describe("canonicalPersonName", () => {
  const known = [{ name: "Hamza S", putIn: 0, takenOut: 0 }];
  it("files a spelling under the one already used", () => {
    expect(canonicalPersonName(known, "  hamza   s ")).toBe("Hamza S");
  });
  it("keeps a new name, tidied", () => {
    expect(canonicalPersonName(known, "  Amine   B ")).toBe("Amine B");
  });
});
```

`src/lib/offline/__tests__/customer-ledger.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { buildCustomerDetail, buildDebtsOverview, buildStatement, buildStatementDto } from "@/lib/offline/customer-ledger";
import type { LocalCustomer, LocalCustomerPayment, LocalCustomerRepair, LocalCustomerSale, LocalSale } from "@/lib/offline/types";

const customer: LocalCustomer = {
  id: "c1", name: "Karim", phone: "0550123456", email: null, address: null, balance: 100, credit_limit: 300,
  last_reminded_at: null, blink_user_id: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z",
};
const sale = (over: Partial<LocalCustomerSale> = {}): LocalCustomerSale => ({
  id: "s1", customer_id: "c1", receipt_no: "1-000001", sale_date: "2026-10-27T10:00:00.000Z", payment_type: "credit", total_amount: 100, discount: 0,
  amount_paid: 0, due_date: null, cancelled_at: null, updated_at: "u",
  items: [{ id: "i1", product_title: "Rice", unit: "kg", quantity: 2, price: 50, discount: 0 }], ...over,
});
const payment = (over: Partial<LocalCustomerPayment> = {}): LocalCustomerPayment => ({
  id: "p1", customer_id: "c1", amount: 40, payment_date: "2026-11-01T10:00:00.000Z", notes: null, kind: "payment", voided_at: null, void_reason: null,
  recorded_by: "Amine", voided_by: null, updated_at: "u", ...over,
});

describe("buildStatement (same vectors as blink-server src/lib/pos-customers.test.ts)", () => {
  const entries = [
    { id: "1", kind: "sale" as const, date: "2026-05-01T00:00:00Z", amount: 100, ref: "A1" },
    { id: "2", kind: "payment" as const, date: "2026-05-10T00:00:00Z", amount: -30, ref: null },
    { id: "3", kind: "sale" as const, date: "2026-06-01T00:00:00Z", amount: 50, ref: "B2" },
  ];
  it("folds unexplained debt into the opening balance and reconciles with the stored balance", () => {
    const s = buildStatement(entries, 140);
    expect([s.opening_balance, s.closing_balance, s.total_charges, s.total_credits]).toEqual([20, 140, 150, 30]);
  });
  it("honours a date range", () => {
    const s = buildStatement(entries, 120, "2026-05-05T00:00:00Z", "2026-05-31T00:00:00Z");
    expect(s.opening_balance).toBe(100);
    expect(s.lines).toHaveLength(1);
    expect(s.closing_balance).toBe(70);
  });
});

describe("buildStatementDto", () => {
  it("lists the unpaid part of credit sales, repairs left on account and live payments, like the server route", () => {
    const repair: LocalCustomerRepair = { id: "r1", customer_id: "c1", ticket_number: 7, device_model: "A12", status: "COLLECTED", final_cost: 50, credit_amount: 20, collected_at: "2026-11-10T10:00:00.000Z", due_date: null, created_at: "c", updated_at: "u" };
    const dto = buildStatementDto({
      customer: { ...customer, balance: 80 },
      payments: [payment(), payment({ id: "p2", amount: 999, voided_at: "2026-11-02T00:00:00.000Z" })],
      sales: [sale({ amount_paid: 10 }), sale({ id: "s2", payment_type: "cash", receipt_no: "1-000002" }), sale({ id: "s3", cancelled_at: "2026-11-03T00:00:00.000Z" })],
      localSales: [],
      repairs: [repair],
      settings: { id: "st", name: "Sinta", logo: null, phone: "0550", pos_settings: { address: "Oran" } },
    });
    expect(dto.lines.map((l) => [l.kind, l.amount])).toEqual([["sale", 90], ["payment", -40], ["repair", 20]]);
    expect(dto.opening_balance).toBe(10);
    expect(dto.closing_balance).toBe(80);
    expect(dto.shop).toMatchObject({ name: "Sinta", address: "Oran", phone: "0550" });
  });
});

describe("buildCustomerDetail", () => {
  it("shows server rows and the sales made on this till that the server has not sent yet, newest first", () => {
    const local = { id: "s9", receiptNo: "2-000001", saleDate: new Date("2026-12-05T10:00:00.000Z"), customerId: "c1", paymentType: "CREDIT", totalAmount: 30, discount: 0, amountPaid: 0, dueDate: null, items: [{ id: "x", product: { name: "Milk", unit: "EACH" }, quantity: 1, price: 30, discount: 0, productId: "p", saleId: "s9", unitCost: null }], customer: { name: "Karim", phone: null }, cancellation: null } as unknown as LocalSale;
    const { customer: detail } = buildCustomerDetail({ customer, payments: [payment()], sales: [sale()], localSales: [local, { ...local, id: "s1" } as LocalSale], repairs: [], shopName: "Sinta" });
    expect(detail.sales.map((s) => s.id)).toEqual(["s9", "s1"]);
    expect(detail.sales[0]).toMatchObject({ receiptNo: "2-000001", paymentType: "CREDIT", totalAmount: 30 });
    expect(detail.payments[0]).toMatchObject({ kind: "PAYMENT", cashier: { name: "Amine" } });
  });
});

describe("buildDebtsOverview", () => {
  it("ages the debt like the server: oldest credit sale first, overdue after its due date", () => {
    const overview = buildDebtsOverview({
      customers: [customer, { ...customer, id: "c2", name: "Paid", balance: 0 }],
      sales: [sale()],
      localSales: [],
      repairs: [],
      payments: [payment()],
      suppliers: [{ id: "u1", name: "Acme", phone: null, balance: 25, last_payment_date: null }],
      shopName: "Sinta",
      now: new Date("2026-12-06T10:00:00.000Z"),
    });
    expect(overview.receivable).toBe(100);
    expect(overview.overdue).toBe(100);
    expect(overview.payable).toBe(25);
    expect(overview.buckets.days31to60).toBe(100);
    expect(overview.customers).toHaveLength(1);
    expect(overview.customers[0]).toMatchObject({ id: "c1", balance: 100, overdueAmount: 100, oldestAgeDays: 40, lastPaymentDate: "2026-11-01T10:00:00.000Z" });
  });
});
```

`src/lib/offline/__tests__/finance-data.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { peopleOf, toCategories, toExpenses, toIncomeEntries } from "@/lib/offline/finance-data";
import type { LocalExpense, LocalFinanceCategory, LocalIncome } from "@/lib/offline/types";

const cats: LocalFinanceCategory[] = [{ id: "k2", name: "Rent", created_at: "c", updated_at: "u" }, { id: "k1", name: "Bills", created_at: "c", updated_at: "u" }];
const expense = (over: Partial<LocalExpense> = {}): LocalExpense => ({ id: "e1", category_id: "k1", description: "Power", amount: 40, expense_date: "2026-12-01T00:00:00.000Z", person_name: "Hamza", staff_id: null, created_at: "c", updated_at: "u", ...over });
const income = (over: Partial<LocalIncome> = {}): LocalIncome => ({ id: "i1", category_id: "k2", details: "Top-up", amount: 500, entry_date: "2026-12-02T00:00:00.000Z", person_name: "hamza", staff_id: null, created_at: "c", updated_at: "u", ...over });

describe("finance data", () => {
  it("lists categories by name", () => {
    expect(toCategories(cats).map((c) => c.name)).toEqual(["Bills", "Rent"]);
  });
  it("joins expenses to their category, newest first, with real dates", () => {
    const list = toExpenses([expense(), expense({ id: "e2", expense_date: "2026-12-03T00:00:00.000Z", category_id: "gone" })], cats);
    expect(list.map((e) => e.id)).toEqual(["e2", "e1"]);
    expect(list[1]).toMatchObject({ categoryId: "k1", category: { id: "k1", name: "Bills" }, personName: "Hamza" });
    expect(list[1].expenseDate).toBeInstanceOf(Date);
    expect(list[0].category.name).toBe("");
  });
  it("joins income to its category", () => {
    const list = toIncomeEntries([income()], cats);
    expect(list[0]).toMatchObject({ details: "Top-up", category: { name: "Rent" } });
    expect(list[0].entryDate).toBeInstanceOf(Date);
  });
  it("totals what each person put in and took out, spellings merged", () => {
    expect(peopleOf([income()], [expense()])).toEqual([{ name: "hamza", putIn: 500, takenOut: 40 }]);
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline/__tests__/route-id.test.ts src/lib/offline/__tests__/customer-ledger.test.ts src/lib/offline/__tests__/finance-data.test.ts src/lib/__tests__/people-canonical.test.ts` → modules not found.

- [ ] **Step 3: Route id** — `src/lib/offline/route-id.ts`

```ts
/**
 * The id in `/customers/<id>` (or `/customers/<id>/statement`), read from the URL.
 * Never `useParams()`: offline, a page may be served from another customer's cached shell, and its
 * baked-in params are that other customer's (spike rule 1).
 */
export function routeIdFromPath(pathname: string | null | undefined, base: string): string | null {
  if (!pathname) return null;
  const clean = pathname.split("?")[0].replace(/\/+$/, "");
  const prefix = `${base.replace(/\/+$/, "")}/`;
  if (!clean.startsWith(prefix)) return null;
  const id = clean.slice(prefix.length).split("/")[0];
  if (!id) return null;
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}
```
`src/hooks/use-route-id.ts`

```ts
"use client";

import { usePathname } from "next/navigation";

import { routeIdFromPath } from "@/lib/offline/route-id";

/** The id of a detail page, from `usePathname()` (see `routeIdFromPath`). */
export function useRouteId(base: string): string | null {
  return routeIdFromPath(usePathname(), base);
}
```

- [ ] **Step 4: Person names** — `src/lib/people.ts`, append (the server canonicalises the same way when it saves, so the till shows the spelling the server will store):

```ts
/** The name to store: an existing person's spelling when it matches ("hamza" files under "Hamza"). */
export function canonicalPersonName(known: PersonTotals[], typed: string): string {
  const cleaned = cleanPersonName(typed);
  const key = personKey(cleaned);
  return known.find((p) => personKey(p.name) === key)?.name ?? cleaned;
}
```

- [ ] **Step 5: Finance models** — `src/lib/offline/finance-data.ts`

```ts
import type { Expense, ExpenseCategory, ExpenseWithCategory, IncomeEntryWithCategory } from "@/lib/blink/types/finance";
import type { LocalExpense, LocalFinanceCategory, LocalIncome } from "@/lib/offline/types";
import { mergePersonTotals, type PersonTotals } from "@/lib/people";

const byDateDesc = (a: Date, b: Date) => b.getTime() - a.getTime();

/** Category list for the managers and pickers: by name. */
export function toCategories(rows: LocalFinanceCategory[]): ExpenseCategory[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, name: c.name }));
}

/** Expenses with their category, newest first. A category deleted since shows an empty name. */
export function toExpenses(rows: LocalExpense[], categories: LocalFinanceCategory[]): ExpenseWithCategory[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return rows
    .map((r): ExpenseWithCategory => {
      const category = byId.get(r.category_id);
      const expense: Expense = { id: r.id, categoryId: r.category_id, description: r.description, amount: r.amount, expenseDate: new Date(r.expense_date), personName: r.person_name };
      return { ...expense, category: { id: r.category_id, name: category?.name ?? "" } };
    })
    .sort((a, b) => byDateDesc(a.expenseDate, b.expenseDate));
}

export function toIncomeEntries(rows: LocalIncome[], categories: LocalFinanceCategory[]): IncomeEntryWithCategory[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  return rows
    .map((r): IncomeEntryWithCategory => {
      const category = byId.get(r.category_id);
      return {
        id: r.id,
        categoryId: r.category_id,
        details: r.details,
        amount: r.amount,
        entryDate: new Date(r.entry_date),
        personName: r.person_name,
        category: category ? { id: category.id, name: category.name } : null,
      };
    })
    .sort((a, b) => byDateDesc(a.entryDate, b.entryDate));
}

/** Who put money in and who took it out, from the local rows (what `GET /pos/finance/people` computes). */
export function peopleOf(income: LocalIncome[], expenses: LocalExpense[]): PersonTotals[] {
  return mergePersonTotals(
    income.map((r) => ({ personName: r.person_name, amount: r.amount })),
    expenses.map((r) => ({ personName: r.person_name, amount: r.amount }))
  );
}
```

- [ ] **Step 6: Ledger models** — `src/lib/offline/customer-ledger.ts`

```ts
import {
  toCustomerWithDetails,
  type CustomerDetailDto,
  type CustomerDto,
  type CustomerWithDetails,
  type StatementDto,
} from "@/lib/blink/types/customers";
import { AGING_BUCKETS, ageCustomerDebt, emptyBuckets, type AgingBucket, type CreditSaleForAging } from "@/lib/debt-aging";
import { roundMoney } from "@/lib/money";
import { repairCreditAsCharge } from "@/lib/repairs";
import type {
  LocalCustomer,
  LocalCustomerPayment,
  LocalCustomerRepair,
  LocalCustomerSale,
  LocalDebtSupplier,
  LocalSale,
  LocalSettings,
} from "@/lib/offline/types";

// ─── Debts overview (types the debts page already uses) ─────────────────
export interface CustomerDebtRow {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  creditLimit: number | null;
  overdueAmount: number;
  oldestAgeDays: number;
  nextDueDate: string | null;
  lastPaymentDate: string | null;
  lastRemindedAt: string | null;
}
export interface SupplierDebtRow {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  lastPaymentDate: string | null;
}
export interface DebtsOverview {
  receivable: number;
  overdue: number;
  payable: number;
  buckets: Record<AgingBucket, number>;
  customers: CustomerDebtRow[];
  suppliers: SupplierDebtRow[];
  shopName: string | null;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** A local customer as the wire shape the existing mappers (`toCustomer`, `toCustomerWithDetails`) take. */
export function customerDto(c: LocalCustomer): CustomerDto {
  return {
    id: c.id,
    name: c.name,
    phone: c.phone,
    email: c.email ?? null,
    address: c.address ?? null,
    balance: c.balance,
    credit_limit: c.credit_limit,
    last_reminded_at: c.last_reminded_at ?? null,
    blink_user_id: c.blink_user_id ?? null,
    created_at: c.created_at ?? c.updated_at,
    updated_at: c.updated_at,
  };
}

type SaleDto = CustomerDetailDto["sales"][number];

function customerSaleDto(s: LocalCustomerSale, customerName: string | null): SaleDto {
  return {
    id: s.id,
    receipt_no: s.receipt_no,
    sale_date: s.sale_date,
    payment_type: s.payment_type,
    total_amount: s.total_amount,
    discount: s.discount,
    amount_paid: s.amount_paid,
    due_date: s.due_date,
    customer_name: customerName,
    cancelled_at: s.cancelled_at,
    items: s.items,
  };
}

/** A sale made on this till that the server has not sent back yet (Stage 1A `LocalSale`). */
export function localSaleToDto(s: LocalSale): SaleDto {
  const cancelledAt = (s as { cancellation?: { at: Date } | null }).cancellation?.at ?? null;
  return {
    id: s.id,
    receipt_no: s.receiptNo,
    sale_date: s.saleDate.toISOString(),
    payment_type: s.paymentType.toLowerCase() as SaleDto["payment_type"],
    total_amount: s.totalAmount,
    discount: s.discount,
    amount_paid: s.amountPaid,
    due_date: iso(s.dueDate),
    customer_name: s.customer?.name ?? null,
    cancelled_at: iso(cancelledAt),
    items: s.items.map((i) => ({
      id: i.id,
      product_id: i.productId,
      product_title: i.product.name,
      unit: i.product.unit.toLowerCase(),
      quantity: i.quantity,
      price: i.price,
      discount: i.discount,
    })),
  };
}

/** Server rows first; a sale made on this till shows until the server's copy arrives (same id). */
function allSales(customerId: string, name: string | null, sales: LocalCustomerSale[], localSales: LocalSale[]): SaleDto[] {
  const known = new Set(sales.map((s) => s.id));
  return [
    ...sales.filter((s) => s.customer_id === customerId).map((s) => customerSaleDto(s, name)),
    ...localSales.filter((s) => s.customerId === customerId && !known.has(s.id)).map(localSaleToDto),
  ].sort((a, b) => b.sale_date.localeCompare(a.sale_date));
}

// ─── Customer detail ────────────────────────────────────────────────────
export function buildCustomerDetail(input: {
  customer: LocalCustomer;
  payments: LocalCustomerPayment[];
  sales: LocalCustomerSale[];
  localSales: LocalSale[];
  repairs: LocalCustomerRepair[];
  shopName: string | null;
}): { customer: CustomerWithDetails; shopName: string | null } {
  const { customer } = input;
  const dto: CustomerDetailDto = {
    customer: customerDto(customer),
    sales: allSales(customer.id, customer.name, input.sales, input.localSales),
    payments: input.payments
      .filter((p) => p.customer_id === customer.id)
      .sort((a, b) => b.payment_date.localeCompare(a.payment_date))
      .map((p) => ({
        id: p.id,
        amount: p.amount,
        payment_date: p.payment_date,
        notes: p.notes,
        kind: p.kind,
        voided_at: p.voided_at,
        void_reason: p.void_reason,
        recorded_by: p.recorded_by,
        voided_by: p.voided_by,
      })),
    repair_jobs: input.repairs
      .filter((r) => r.customer_id === customer.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((r) => ({
        id: r.id,
        ticket_number: r.ticket_number,
        device_model: r.device_model,
        status: r.status,
        final_cost: r.final_cost,
        credit_amount: r.credit_amount,
        collected_at: r.collected_at,
        due_date: r.due_date,
        created_at: r.created_at,
        updated_at: r.updated_at,
      })),
    shop_name: input.shopName,
  };
  return { customer: toCustomerWithDetails(dto), shopName: input.shopName };
}

// ─── Statement (the server's buildStatement, ported) ────────────────────
export interface StatementEntry {
  id: string;
  kind: "sale" | "repair" | "payment" | "write_off";
  date: string;
  /** Positive = adds to what the customer owes; negative = reduces it. */
  amount: number;
  ref: string | null;
}

/**
 * Builds a statement over [from, to]. `currentBalance` is the stored balance: whatever the entries do
 * not explain (debt from before the app, corrections) is folded into the opening balance, so the
 * closing figure always reconciles with the customer's account.
 * KEEP IN STEP with blink-server `buildStatement` (src/lib/pos-customers.ts); same test vectors.
 */
export function buildStatement(entries: StatementEntry[], currentBalance: number, from?: string | null, to?: string | null) {
  const sorted = [...entries].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const explained = roundMoney(sorted.reduce((s, e) => s + e.amount, 0));
  const carried = roundMoney(currentBalance - explained);
  const fromMs = from ? new Date(from).getTime() : null;
  const toMs = to ? new Date(to).getTime() : null;

  let opening = carried;
  const inRange: StatementEntry[] = [];
  for (const e of sorted) {
    const t = new Date(e.date).getTime();
    if (fromMs !== null && t < fromMs) opening = roundMoney(opening + e.amount);
    else if (toMs !== null && t > toMs) continue;
    else inRange.push(e);
  }

  let running = opening;
  let charges = 0;
  let credits = 0;
  const lines = inRange.map((e) => {
    running = roundMoney(running + e.amount);
    if (e.amount >= 0) charges = roundMoney(charges + e.amount);
    else credits = roundMoney(credits - e.amount);
    return { ...e, balance: running };
  });
  return { opening_balance: opening, closing_balance: running, total_charges: charges, total_credits: credits, lines };
}

/** The account statement the printable page shows (the server's GET /pos/customers/{id}/statement, from local rows). */
export function buildStatementDto(input: {
  customer: LocalCustomer;
  payments: LocalCustomerPayment[];
  sales: LocalCustomerSale[];
  localSales: LocalSale[];
  repairs: LocalCustomerRepair[];
  settings: LocalSettings | undefined;
  from?: string | null;
  to?: string | null;
}): StatementDto {
  const { customer } = input;
  const entries: StatementEntry[] = [];
  for (const s of allSales(customer.id, customer.name, input.sales, input.localSales)) {
    if (s.payment_type !== "credit" || s.cancelled_at) continue; // a cancelled sale's debt was removed from the balance
    const charge = roundMoney(s.total_amount - s.discount - s.amount_paid);
    if (charge > 0) entries.push({ id: s.id, kind: "sale", date: s.sale_date, amount: charge, ref: s.receipt_no });
  }
  for (const r of input.repairs) {
    if (r.customer_id === customer.id && r.credit_amount > 0) {
      entries.push({ id: r.id, kind: "repair", date: r.collected_at ?? r.updated_at, amount: r.credit_amount, ref: String(r.ticket_number) });
    }
  }
  for (const p of input.payments) {
    if (p.customer_id === customer.id && !p.voided_at) entries.push({ id: p.id, kind: p.kind, date: p.payment_date, amount: -p.amount, ref: p.notes });
  }
  const st = buildStatement(entries, customer.balance, input.from, input.to);
  const s = input.settings;
  const extra = (s?.pos_settings ?? {}) as Record<string, string | undefined>;
  return {
    customer: customerDto(customer),
    shop: { name: s?.name ?? null, address: extra.address ?? null, phone: s?.phone ?? null, email: extra.email ?? null, logo: s?.logo ?? null },
    from: input.from ?? null,
    to: input.to ?? null,
    ...st,
  };
}

// ─── Debts overview (the server's GET /pos/customers/debts, from local rows) ─
export function buildDebtsOverview(input: {
  customers: LocalCustomer[];
  sales: LocalCustomerSale[];
  localSales: LocalSale[];
  repairs: LocalCustomerRepair[];
  payments: LocalCustomerPayment[];
  suppliers: LocalDebtSupplier[];
  shopName: string | null;
  now?: Date;
}): DebtsOverview {
  const now = input.now ?? new Date();
  const lastPayment = new Map<string, string>();
  for (const p of [...input.payments].sort((a, b) => b.payment_date.localeCompare(a.payment_date))) {
    if (p.kind === "payment" && !p.voided_at && !lastPayment.has(p.customer_id)) lastPayment.set(p.customer_id, p.payment_date);
  }

  const buckets = emptyBuckets();
  const customers = input.customers
    // Float residue can leave a "paid" customer at 0.0000001.
    .filter((c) => roundMoney(c.balance) > 0)
    .map((c): CustomerDebtRow => {
      const charges: CreditSaleForAging[] = [
        ...allSales(c.id, c.name, input.sales, input.localSales)
          .filter((s) => s.payment_type === "credit" && !s.cancelled_at)
          .map((s) => ({ id: s.id, saleDate: s.sale_date, dueDate: s.due_date, totalAmount: s.total_amount, discount: s.discount, amountPaid: s.amount_paid })),
        ...input.repairs
          .filter((r) => r.customer_id === c.id)
          .map((r) => repairCreditAsCharge({ id: r.id, collectedAt: r.collected_at, dueDate: r.due_date, creditAmount: r.credit_amount, updatedAt: r.updated_at }))
          .filter((r): r is CreditSaleForAging => r !== null),
      ];
      const aging = ageCustomerDebt(c.balance, charges, c.created_at ?? c.updated_at, now);
      for (const b of AGING_BUCKETS) buckets[b] = roundMoney(buckets[b] + aging.buckets[b]);
      return {
        id: c.id,
        name: c.name,
        phone: c.phone,
        balance: aging.outstanding,
        creditLimit: c.credit_limit,
        overdueAmount: aging.overdueAmount,
        oldestAgeDays: aging.oldestAgeDays,
        nextDueDate: iso(aging.nextDueDate),
        lastPaymentDate: lastPayment.get(c.id) ?? null,
        lastRemindedAt: c.last_reminded_at ?? null,
      };
    })
    // Most urgent first: overdue money, then the largest balances.
    .sort((a, b) => b.overdueAmount - a.overdueAmount || b.balance - a.balance);

  const suppliers = input.suppliers
    .filter((s) => roundMoney(s.balance) > 0)
    .sort((a, b) => b.balance - a.balance)
    .map((s): SupplierDebtRow => ({ id: s.id, name: s.name, phone: s.phone, balance: roundMoney(s.balance), lastPaymentDate: s.last_payment_date }));

  const sum = (xs: number[]) => roundMoney(xs.reduce((a, b) => a + b, 0));
  return {
    receivable: sum(customers.map((c) => c.balance)),
    overdue: sum(customers.map((c) => c.overdueAmount)),
    payable: sum(suppliers.map((s) => s.balance)),
    buckets,
    customers,
    suppliers,
    shopName: input.shopName,
  };
}
```

- [ ] **Step 7: Run, expect pass; commit**

```bash
npx vitest run src/lib && npm run typecheck
git add -A && git commit -m "feat(offline): customer detail, statement, debts and finance view models from local rows

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: the new tests pass. In `buildStatementDto`'s test the lines are sorted by date: sale 2026-10-27 (90), payment 2026-11-01 (-40), repair 2026-11-10 (20); explained 70, balance 80 → opening 10. If `ageCustomerDebt` in this repo differs from the server's in a way that changes the debts test, fix the **POS** copy: the server is the reference.

---

## Task 8: Customer writes go through the queue (POS, test first)

Each function saves the change locally and queues the operation in ONE IndexedDB transaction (`enqueue(db, { kind, payload, apply, staffId })`). They keep the old server actions' signatures and result shapes (`{ success }`, `{ errors }`, `{ message }`, `{ error }`), so the components change by one line. The zod schemas are the ones the old actions used, moved to a plain module (a `"use server"` file cannot export them).

**Files:**
- Create: `src/lib/offline/write-ctx.ts`, `src/lib/offline/money-schemas.ts`, `src/lib/offline/customer-writes.ts`, `src/lib/offline/__tests__/customer-writes.test.ts`

- [ ] **Step 1: Failing tests** — `src/lib/offline/__tests__/customer-writes.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { addPayment, deleteCustomer, markCustomerReminded, upsertCustomer, voidPayment, writeOffDebt } from "@/lib/offline/customer-writes";
import { PosLocalDb } from "@/lib/offline/db";
import { pendingOps } from "@/lib/offline/outbox";
import type { WriteCtx } from "@/lib/offline/write-ctx";

let n = 0;
let db: PosLocalDb;
const at = new Date("2026-12-06T10:00:00.000Z");
const ctx = (over: Partial<WriteCtx> = {}): WriteCtx => ({ db, staffId: null, userName: "hamza", role: "owner", t: (k) => k, now: () => at, ...over });

beforeEach(async () => {
  db = new PosLocalDb(`customer-writes-${++n}`);
  await db.customers.put({
    id: "c1", name: "Karim", phone: "0550123456", email: "k@x.dz", address: null, balance: 100, credit_limit: null,
    last_reminded_at: null, blink_user_id: null, created_at: "2026-01-01T00:00:00.000Z", updated_at: "2026-12-01T00:00:00.000Z",
  });
});

describe("customer create / edit", () => {
  it("creates a customer under its own id and queues it with who made it", async () => {
    const res = await upsertCustomer(ctx({ staffId: "staff-a" }), { name: " Amine ", phone: "0661000000", email: "", address: "", creditLimit: "500" });
    expect(res).toMatchObject({ success: true });
    const row = (await db.customers.toArray()).find((c) => c.name === "Amine")!;
    expect(row).toMatchObject({ phone: "0661000000", email: null, credit_limit: 500, balance: 0 });
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "customer.create", staffId: "staff-a" });
    expect(op.payload).toEqual({ customer_id: row.id, name: "Amine", phone: "0661000000", email: null, address: null, credit_limit: 500 });
  });
  it("refuses an email another customer already has, and queues nothing", async () => {
    expect(await upsertCustomer(ctx(), { name: "Other", email: "k@x.dz" })).toEqual({ errors: { email: ["sync.money.err.email_taken"] } });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("an edit sends only what changed, with what the till saw", async () => {
    await upsertCustomer(ctx(), { id: "c1", name: "Karim B", phone: "0550123456", email: "k@x.dz", address: "", creditLimit: "250" });
    const [op] = await pendingOps(db);
    expect(op.kind).toBe("customer.update");
    expect(op.payload).toEqual({ customer_id: "c1", changes: { name: "Karim B", credit_limit: 250 }, base: { name: "Karim", credit_limit: null } });
    expect(await db.customers.get("c1")).toMatchObject({ name: "Karim B", credit_limit: 250 });
  });
  it("an edit that changes nothing queues nothing", async () => {
    await upsertCustomer(ctx(), { id: "c1", name: "Karim", phone: "0550123456", email: "k@x.dz", address: "" });
    expect(await pendingOps(db)).toEqual([]);
  });
});

describe("payments", () => {
  it("lowers the balance at once and is queued under its own id", async () => {
    expect(await addPayment(ctx({ staffId: "staff-a", userName: "Amine" }), { customerId: "c1", amount: "60", notes: " cash " })).toEqual({ success: true });
    expect((await db.customers.get("c1"))?.balance).toBe(40);
    const p = (await db.customerPayments.toArray())[0];
    expect(p).toMatchObject({ customer_id: "c1", amount: 60, kind: "payment", notes: "cash", recorded_by: "Amine", payment_date: at.toISOString() });
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "customer.payment", staffId: "staff-a" });
    expect(op.payload).toEqual({ payment_id: p.id, customer_id: "c1", amount: 60, notes: "cash" });
  });
  it("accepts paying more than is owed (the server flags it)", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "150" });
    expect((await db.customers.get("c1"))?.balance).toBe(-50);
  });
});

describe("write-off", () => {
  it("is refused for a cashier", async () => {
    expect(await writeOffDebt(ctx({ role: "cashier" }), { customerId: "c1", amount: 10, reason: "lost" })).toEqual({ error: "sync.money.err.role_denied" });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("is refused above what the customer owes", async () => {
    const res = await writeOffDebt(ctx(), { customerId: "c1", amount: 150, reason: "lost" });
    expect(res).toEqual({ error: "sync.money.err.amount_exceeds_balance" });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("lowers the balance and is queued with its reason", async () => {
    expect(await writeOffDebt(ctx({ role: "manager" }), { customerId: "c1", amount: 40, reason: " lost " })).toEqual({ success: true });
    expect((await db.customers.get("c1"))?.balance).toBe(60);
    const p = (await db.customerPayments.toArray())[0];
    expect(p).toMatchObject({ kind: "write_off", amount: 40, notes: "lost" });
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "customer.writeoff", payload: { payment_id: p.id, customer_id: "c1", amount: 40, reason: "lost" } });
  });
});

describe("void", () => {
  it("gives the amount back, strikes the entry, and is queued", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "60" });
    const p = (await db.customerPayments.toArray())[0];
    expect(await voidPayment(ctx(), { paymentId: p.id, reason: " typo " })).toEqual({ success: true });
    expect((await db.customers.get("c1"))?.balance).toBe(100);
    expect(await db.customerPayments.get(p.id)).toMatchObject({ voided_at: at.toISOString(), void_reason: "typo", voided_by: "hamza" });
    const ops = await pendingOps(db);
    expect(ops[1]).toMatchObject({ kind: "customer.payment.void", payload: { payment_id: p.id, reason: "typo" } });
  });
  it("cannot be done twice, or by a cashier", async () => {
    await addPayment(ctx(), { customerId: "c1", amount: "60" });
    const p = (await db.customerPayments.toArray())[0];
    expect(await voidPayment(ctx({ role: "cashier" }), { paymentId: p.id, reason: "typo" })).toEqual({ error: "sync.money.err.role_denied" });
    await voidPayment(ctx(), { paymentId: p.id, reason: "typo" });
    expect(await voidPayment(ctx(), { paymentId: p.id, reason: "typo" })).toEqual({ error: "sync.money.err.already_voided" });
  });
});

describe("delete", () => {
  it("is refused while the customer owes money or has sales", async () => {
    expect(await deleteCustomer(ctx(), "c1")).toEqual({ error: "sync.money.err.has_balance" });
    await db.customers.update("c1", { balance: 0 });
    await db.customerSales.put({ id: "s1", customer_id: "c1", receipt_no: "1-000001", sale_date: "2026-11-01T00:00:00.000Z", payment_type: "cash", total_amount: 5, discount: 0, amount_paid: 5, due_date: null, cancelled_at: null, updated_at: "u", items: [] });
    expect(await deleteCustomer(ctx(), "c1")).toEqual({ error: "sync.money.err.has_history" });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("removes the customer and their payments, and queues the delete with what the till saw", async () => {
    await db.customers.update("c1", { balance: 0 });
    await db.customerPayments.put({ id: "p1", customer_id: "c1", amount: 5, payment_date: "2026-11-01T00:00:00.000Z", notes: null, kind: "payment", voided_at: null, void_reason: null, recorded_by: null, voided_by: null, updated_at: "u" });
    expect(await deleteCustomer(ctx(), "c1")).toEqual({ success: true });
    expect(await db.customers.get("c1")).toBeUndefined();
    expect(await db.customerPayments.count()).toBe(0);
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "customer.delete", payload: { customer_id: "c1", base: { name: "Karim", phone: "0550123456", email: "k@x.dz", address: null, credit_limit: null } } });
  });
});

describe("reminder mark", () => {
  it("is queued and shown at once", async () => {
    expect(await markCustomerReminded(ctx(), "c1")).toEqual({ success: true });
    expect((await db.customers.get("c1"))?.last_reminded_at).toBe(at.toISOString());
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "customer.remind", payload: { customer_id: "c1" } });
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline/__tests__/customer-writes.test.ts` → modules not found.

- [ ] **Step 3: Shared context** — `src/lib/offline/write-ctx.ts`

```ts
import type { PosLocalDb } from "@/lib/offline/db";

export type Translate = (key: string, opts?: Record<string, unknown>) => string;

/** What a write function needs to know about the till and the person at it. */
export interface WriteCtx {
  db: PosLocalDb;
  /** Who is unlocked on the till (null = the owner). Sent with every operation. */
  staffId: string | null;
  /** Shown as "recorded by". */
  userName: string;
  /** `user.posRole`: owner | manager | cashier | repair. */
  role: string | null;
  t: Translate;
  now?: () => Date;
}

export const clockOf = (ctx: WriteCtx): (() => Date) => ctx.now ?? (() => new Date());

/** The roles that may forgive debt, void a payment and use the finance screens (owner, manager, repair). */
export const isOwnerLike = (role: string | null) => role === "owner" || role === "manager" || role === "repair";
/** Deleting an expense is for the owner and managers only, as on the server. */
export const isOwnerOrManager = (role: string | null) => role === "owner" || role === "manager";

export const blank = (v: string | null | undefined): string | null => {
  const s = (v ?? "").trim();
  return s === "" ? null : s;
};
```

- [ ] **Step 4: Schemas** — `src/lib/offline/money-schemas.ts` (the schemas of the old actions, unchanged)

```ts
import { z } from "zod";

/**
 * The customer's credit ceiling. `FormData` only carries strings, so the raw value is normalised first:
 * a missing field is left `undefined` (the column is then left alone on an update), while an empty box
 * becomes `null`, which means "no limit". A limit of `0` means the customer may not take credit at all.
 */
const CreditLimitSchema = z.preprocess(
  (value) => {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed === "") return null;
      const parsed = Number(trimmed);
      return Number.isNaN(parsed) ? value : parsed;
    }
    return value;
  },
  z.number().nonnegative("Credit limit cannot be negative").finite("Credit limit must be a number").nullable().optional()
);

export const CustomerSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional(),
  email: z.string().email("Invalid email").optional().or(z.literal("")),
  address: z.string().optional(),
  creditLimit: CreditLimitSchema,
});

export const PaymentSchema = z.object({
  customerId: z.string().min(1, "Customer ID is required"),
  amount: z.coerce.number().positive("Payment amount must be positive"),
  notes: z.string().optional(),
});

export const VoidPaymentSchema = z.object({
  paymentId: z.string().min(1),
  reason: z.string().trim().min(1, "Give a reason for voiding this entry.").max(190),
});

export const WriteOffSchema = z.object({
  customerId: z.string().min(1),
  amount: z.coerce.number().positive("The amount must be positive").finite(),
  reason: z.string().trim().min(1, "Give a reason for the write-off.").max(190),
});

export const ExpenseSchema = z.object({
  id: z.string().optional(),
  description: z.string().min(1, "Description is required"),
  amount: z.coerce.number().positive("Amount must be a positive number"),
  expenseDate: z.coerce.date(),
  categoryId: z.string().min(1, "Category is required"),
  personName: z.string().trim().min(1, "Name is required").max(60),
});

export const IncomeEntrySchema = z.object({
  id: z.string().optional(),
  details: z.string().min(1, "Details are required"),
  amount: z.coerce.number().positive("Amount must be a positive number"),
  entryDate: z.coerce.date(),
  categoryId: z.string().min(1, "Category is required"),
  personName: z.string().trim().min(1, "Name is required").max(60),
});

export const CategorySchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Category name is required"),
});
```

- [ ] **Step 5: Implement** — `src/lib/offline/customer-writes.ts`

```ts
import { roundMoney } from "@/lib/money";
import { CustomerSchema, PaymentSchema, VoidPaymentSchema, WriteOffSchema } from "@/lib/offline/money-schemas";
import { enqueue } from "@/lib/offline/outbox";
import type { PosLocalDb } from "@/lib/offline/db";
import type { LocalCustomer, LocalCustomerPayment } from "@/lib/offline/types";
import { blank, clockOf, isOwnerLike, type WriteCtx } from "@/lib/offline/write-ctx";

/*
 * Every write on the customer screens: saved on this PC and queued in one step (online or offline).
 * The server applies the queued operation with the same code as its online endpoint; what comes back
 * from the next pull replaces the local guess. Result shapes are those of the old server actions.
 */

async function addToBalance(db: PosLocalDb, customerId: string, delta: number) {
  const c = await db.customers.get(customerId);
  if (c) await db.customers.update(customerId, { balance: roundMoney(c.balance + delta) });
}

/** Create (no `id`) or edit (`id`) a customer. Values as the form's FormData entries. */
export async function upsertCustomer(ctx: WriteCtx, values: Record<string, unknown>) {
  const parsed = CustomerSchema.safeParse(values);
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  const { id, ...data } = parsed.data;
  const clock = clockOf(ctx);
  const when = clock().toISOString();

  const fields: Record<string, string | number | null> = {
    name: data.name.trim(),
    phone: blank(data.phone),
    email: blank(data.email),
    address: blank(data.address),
  };
  // undefined → leave the limit alone; null → no limit; number → set (rounded).
  if (data.creditLimit !== undefined) fields.credit_limit = typeof data.creditLimit === "number" ? roundMoney(data.creditLimit) : null;

  const email = fields.email as string | null;
  if (email && (await ctx.db.customers.toArray()).some((c) => c.id !== id && c.email === email)) {
    return { errors: { email: [ctx.t("sync.money.err.email_taken")] } };
  }

  if (!id) {
    const row: LocalCustomer = {
      id: crypto.randomUUID(),
      name: fields.name as string,
      phone: fields.phone as string | null,
      email,
      address: fields.address as string | null,
      balance: 0,
      credit_limit: (fields.credit_limit as number | null | undefined) ?? null,
      last_reminded_at: null,
      blink_user_id: null,
      created_at: when,
      updated_at: when,
    };
    await enqueue(
      ctx.db,
      {
        kind: "customer.create",
        staffId: ctx.staffId,
        payload: { customer_id: row.id, name: row.name, phone: row.phone, email: row.email, address: row.address, credit_limit: row.credit_limit },
        apply: async () => {
          await ctx.db.customers.put(row);
        },
      },
      clock
    );
    return { success: true as const, customer: row };
  }

  const current = await ctx.db.customers.get(id);
  if (!current) return { message: ctx.t("sync.money.err.not_found") };
  const changes: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};
  for (const [key, next] of Object.entries(fields)) {
    const prev = (current as unknown as Record<string, unknown>)[key] ?? null;
    if (next !== prev) {
      changes[key] = next;
      base[key] = prev;
    }
  }
  if (Object.keys(changes).length === 0) return { success: true as const, customer: current };
  await enqueue(
    ctx.db,
    {
      kind: "customer.update",
      staffId: ctx.staffId,
      payload: { customer_id: id, changes, base },
      apply: async () => {
        await ctx.db.customers.update(id, changes as Partial<LocalCustomer>);
      },
    },
    clock
  );
  return { success: true as const, customer: { ...current, ...changes } as LocalCustomer };
}

/** Same rules as the server: no balance, no sales, no repairs. The server checks again and lists a delete it skips. */
export async function deleteCustomer(ctx: WriteCtx, customerId: string) {
  const c = await ctx.db.customers.get(customerId);
  if (!c) return { success: true as const };
  if (roundMoney(c.balance) !== 0) return { error: ctx.t("sync.money.err.has_balance") };
  const history =
    (await ctx.db.customerSales.where("customer_id").equals(customerId).count()) +
    (await ctx.db.customerRepairs.where("customer_id").equals(customerId).count()) +
    (await ctx.db.sales.filter((s) => s.customerId === customerId).count());
  if (history > 0) return { error: ctx.t("sync.money.err.has_history") };
  await enqueue(
    ctx.db,
    {
      kind: "customer.delete",
      staffId: ctx.staffId,
      payload: { customer_id: customerId, base: { name: c.name, phone: c.phone, email: c.email ?? null, address: c.address ?? null, credit_limit: c.credit_limit } },
      apply: async () => {
        await ctx.db.customerPayments.where("customer_id").equals(customerId).delete();
        await ctx.db.customers.delete(customerId);
      },
    },
    clockOf(ctx)
  );
  return { success: true as const };
}

/** Money received. Allowed above the balance: the customer is then in credit and the server flags it. */
export async function addPayment(ctx: WriteCtx, values: Record<string, unknown>) {
  const parsed = PaymentSchema.safeParse(values);
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  const { customerId, notes } = parsed.data;
  const amount = roundMoney(parsed.data.amount);
  if (!(await ctx.db.customers.get(customerId))) return { error: ctx.t("sync.money.err.not_found") };
  const clock = clockOf(ctx);
  const when = clock().toISOString();
  const row: LocalCustomerPayment = {
    id: crypto.randomUUID(),
    customer_id: customerId,
    amount,
    payment_date: when,
    notes: blank(notes),
    kind: "payment",
    voided_at: null,
    void_reason: null,
    recorded_by: ctx.userName,
    voided_by: null,
    updated_at: when,
  };
  await enqueue(
    ctx.db,
    {
      kind: "customer.payment",
      staffId: ctx.staffId,
      payload: { payment_id: row.id, customer_id: customerId, amount, notes: row.notes },
      apply: async () => {
        await ctx.db.customerPayments.put(row);
        await addToBalance(ctx.db, customerId, -amount);
      },
    },
    clock
  );
  return { success: true as const };
}

/** Forgives part or all of a debt. Owner, manager, repair. Never more than is owed (the server clamps again). */
export async function writeOffDebt(ctx: WriteCtx, input: { customerId: string; amount: number; reason: string }) {
  if (!isOwnerLike(ctx.role)) return { error: ctx.t("sync.money.err.role_denied") };
  const parsed = WriteOffSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  const { customerId, reason } = parsed.data;
  const amount = roundMoney(parsed.data.amount);
  const customer = await ctx.db.customers.get(customerId);
  if (!customer) return { error: ctx.t("sync.money.err.not_found") };
  const owed = roundMoney(customer.balance);
  if (amount > owed) return { error: ctx.t("sync.money.err.amount_exceeds_balance", { balance: owed.toFixed(2) }) };
  const clock = clockOf(ctx);
  const when = clock().toISOString();
  const row: LocalCustomerPayment = {
    id: crypto.randomUUID(),
    customer_id: customerId,
    amount,
    payment_date: when,
    notes: reason,
    kind: "write_off",
    voided_at: null,
    void_reason: null,
    recorded_by: ctx.userName,
    voided_by: null,
    updated_at: when,
  };
  await enqueue(
    ctx.db,
    {
      kind: "customer.writeoff",
      staffId: ctx.staffId,
      payload: { payment_id: row.id, customer_id: customerId, amount, reason },
      apply: async () => {
        await ctx.db.customerPayments.put(row);
        await addToBalance(ctx.db, customerId, -amount);
      },
    },
    clock
  );
  return { success: true as const };
}

/** Cancels a payment or write-off entered by mistake: the amount goes back on the balance, the entry stays, struck through. */
export async function voidPayment(ctx: WriteCtx, input: { paymentId: string; reason: string }) {
  if (!isOwnerLike(ctx.role)) return { error: ctx.t("sync.money.err.role_denied") };
  const parsed = VoidPaymentSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid request." };
  const { paymentId, reason } = parsed.data;
  const payment = await ctx.db.customerPayments.get(paymentId);
  if (!payment) return { error: ctx.t("sync.money.err.not_found") };
  if (payment.voided_at) return { error: ctx.t("sync.money.err.already_voided") };
  const clock = clockOf(ctx);
  const when = clock().toISOString();
  await enqueue(
    ctx.db,
    {
      kind: "customer.payment.void",
      staffId: ctx.staffId,
      payload: { payment_id: paymentId, reason },
      apply: async () => {
        await ctx.db.customerPayments.update(paymentId, { voided_at: when, void_reason: reason, voided_by: ctx.userName });
        await addToBalance(ctx.db, payment.customer_id, payment.amount);
      },
    },
    clock
  );
  return { success: true as const };
}

/** Records that someone has just sent this customer a reminder (the sending itself needs the internet). */
export async function markCustomerReminded(ctx: WriteCtx, customerId: string) {
  if (!(await ctx.db.customers.get(customerId))) return { error: ctx.t("sync.money.err.not_found") };
  const clock = clockOf(ctx);
  await enqueue(
    ctx.db,
    {
      kind: "customer.remind",
      staffId: ctx.staffId,
      payload: { customer_id: customerId },
      apply: async () => {
        await ctx.db.customers.update(customerId, { last_reminded_at: clock().toISOString() });
      },
    },
    clock
  );
  return { success: true as const };
}
```

- [ ] **Step 6: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): customer writes saved locally and queued

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: 14 new tests pass.

---

## Task 9: Expense, income and category writes (POS, test first)

One module for both ledgers (they differ only in field names). Same signatures and result shapes as the old server actions `upsertExpense`, `deleteExpense`, `upsertExpenseCategory`, `deleteExpenseCategory`, `upsertIncomeEntry`, `deleteIncomeEntry`, `upsertIncomeCategory`, `deleteIncomeCategory`, plus a `type` argument.

**Files:**
- Create: `src/lib/offline/finance-writes.ts`, `src/lib/offline/__tests__/finance-writes.test.ts`

- [ ] **Step 1: Failing tests** — `src/lib/offline/__tests__/finance-writes.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { deleteCategory, deleteEntry, upsertCategory, upsertEntry } from "@/lib/offline/finance-writes";
import { pendingOps } from "@/lib/offline/outbox";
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
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline/__tests__/finance-writes.test.ts` → module not found.

- [ ] **Step 3: Implement** — `src/lib/offline/finance-writes.ts`

```ts
import type { Table } from "dexie";

import { roundMoney } from "@/lib/money";
import { peopleOf } from "@/lib/offline/finance-data";
import { CategorySchema, ExpenseSchema, IncomeEntrySchema } from "@/lib/offline/money-schemas";
import { enqueue } from "@/lib/offline/outbox";
import type { LocalExpense, LocalFinanceCategory, LocalIncome } from "@/lib/offline/types";
import { clockOf, isOwnerLike, isOwnerOrManager, type WriteCtx } from "@/lib/offline/write-ctx";
import { canonicalPersonName } from "@/lib/people";

export type FinanceType = "expense" | "income";

/** Expenses and other income are one shape with different names. */
const CFG = {
  expense: { table: "expenses", categories: "expenseCategories", idKey: "expense_id", textKey: "description", dateKey: "expense_date" },
  income: { table: "income", categories: "incomeCategories", idKey: "income_id", textKey: "details", dateKey: "entry_date" },
} as const;

type Entry = LocalExpense | LocalIncome;
type Fields = { text: string; amount: number; date: Date; categoryId: string; personName: string; id?: string };

function parseEntry(type: FinanceType, values: Record<string, unknown>): { ok: true; v: Fields } | { ok: false; errors: Record<string, string[] | undefined> } {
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

/** Create (no `id`) or edit (`id`) an expense / income entry. Values as the form's FormData entries. */
export async function upsertEntry(ctx: WriteCtx, type: FinanceType, values: Record<string, unknown>) {
  if (!isOwnerLike(ctx.role)) return { error: ctx.t("sync.money.err.role_denied") };
  const cfg = CFG[type];
  const parsed = parseEntry(type, values);
  if (!parsed.ok) return { errors: parsed.errors };
  const v = parsed.v;
  if (!(await ctx.db.table(cfg.categories).get(v.categoryId))) return { errors: { categoryId: [ctx.t("sync.money.err.category_not_found")] } };

  const people = peopleOf(await ctx.db.income.toArray(), await ctx.db.expenses.toArray());
  const next = {
    [cfg.textKey]: v.text,
    amount: roundMoney(v.amount),
    [cfg.dateKey]: v.date.toISOString(),
    category_id: v.categoryId,
    person_name: canonicalPersonName(people, v.personName),
  } as Record<string, string | number>;
  const clock = clockOf(ctx);
  const when = clock().toISOString();
  const table = ctx.db.table(cfg.table) as Table<Entry, string>;

  if (!v.id) {
    const row = { id: crypto.randomUUID(), ...next, staff_id: ctx.staffId, created_at: when, updated_at: when } as unknown as Entry;
    await enqueue(
      ctx.db,
      {
        kind: `${type}.create`,
        staffId: ctx.staffId,
        payload: { [cfg.idKey]: row.id, ...next },
        apply: async () => {
          await table.put(row);
        },
      },
      clock
    );
    return { success: true as const };
  }

  const id = v.id;
  const current = (await table.get(id)) as unknown as Record<string, unknown> | undefined;
  if (!current) return { error: ctx.t("sync.money.err.not_found") };
  const changes: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(next)) {
    const prev = current[key];
    const same =
      key === "amount" ? roundMoney(Number(prev)) === value : key === cfg.dateKey ? Date.parse(String(prev)) === Date.parse(String(value)) : String(prev ?? "").trim() === String(value).trim();
    if (!same) {
      changes[key] = value;
      base[key] = prev ?? null;
    }
  }
  if (Object.keys(changes).length === 0) return { success: true as const };
  await enqueue(
    ctx.db,
    {
      kind: `${type}.update`,
      staffId: ctx.staffId,
      payload: { [cfg.idKey]: id, changes, base },
      apply: async () => {
        await table.update(id, changes as Partial<Entry>);
      },
    },
    clock
  );
  return { success: true as const };
}

/** Deleting an expense is owner / manager only (as on the server); income follows the finance screens' roles. */
export async function deleteEntry(ctx: WriteCtx, type: FinanceType, id: string) {
  if (!(type === "expense" ? isOwnerOrManager(ctx.role) : isOwnerLike(ctx.role))) return { error: ctx.t("sync.money.err.role_denied") };
  const cfg = CFG[type];
  const table = ctx.db.table(cfg.table) as Table<Entry, string>;
  const current = (await table.get(id)) as unknown as Record<string, unknown> | undefined;
  if (!current) return { success: true as const };
  await enqueue(
    ctx.db,
    {
      kind: `${type}.delete`,
      staffId: ctx.staffId,
      payload: {
        [cfg.idKey]: id,
        base: { [cfg.textKey]: current[cfg.textKey], amount: current.amount, [cfg.dateKey]: current[cfg.dateKey], category_id: current.category_id, person_name: current.person_name },
      },
      apply: async () => {
        await table.delete(id);
      },
    },
    clockOf(ctx)
  );
  return { success: true as const };
}

/** Create (no `id`) or rename (`id`) a category of expenses or of income. */
export async function upsertCategory(ctx: WriteCtx, type: FinanceType, values: Record<string, unknown>) {
  if (!isOwnerLike(ctx.role)) return { message: ctx.t("sync.money.err.role_denied") };
  const cfg = CFG[type];
  const parsed = CategorySchema.safeParse(values);
  if (!parsed.success) return { errors: parsed.error.flatten().fieldErrors };
  const { id } = parsed.data;
  const name = parsed.data.name.trim();
  const table = ctx.db.table(cfg.categories) as Table<LocalFinanceCategory, string>;
  if ((await table.toArray()).some((c) => c.id !== id && c.name === name)) return { errors: { name: [ctx.t("sync.money.err.category_duplicate")] } };
  const clock = clockOf(ctx);
  const when = clock().toISOString();

  if (!id) {
    const row: LocalFinanceCategory = { id: crypto.randomUUID(), name, created_at: when, updated_at: when };
    await enqueue(
      ctx.db,
      {
        kind: "finance_category.create",
        staffId: ctx.staffId,
        payload: { type, category_id: row.id, name },
        apply: async () => {
          await table.put(row);
        },
      },
      clock
    );
    return { success: true as const };
  }

  const current = await table.get(id);
  if (!current) return { message: ctx.t("sync.money.err.not_found") };
  if (current.name === name) return { success: true as const };
  await enqueue(
    ctx.db,
    {
      kind: "finance_category.update",
      staffId: ctx.staffId,
      payload: { type, category_id: id, changes: { name }, base: { name: current.name } },
      apply: async () => {
        await table.update(id, { name });
      },
    },
    clock
  );
  return { success: true as const };
}

export async function deleteCategory(ctx: WriteCtx, type: FinanceType, id: string) {
  if (!isOwnerLike(ctx.role)) return { error: ctx.t("sync.money.err.role_denied") };
  const cfg = CFG[type];
  const table = ctx.db.table(cfg.categories) as Table<LocalFinanceCategory, string>;
  const current = await table.get(id);
  if (!current) return { success: true as const };
  const used = await (ctx.db.table(cfg.table) as Table<Entry, string>).filter((e) => e.category_id === id).count();
  if (used > 0) return { error: ctx.t("sync.money.err.category_in_use") };
  await enqueue(
    ctx.db,
    {
      kind: "finance_category.delete",
      staffId: ctx.staffId,
      payload: { type, category_id: id, base: { name: current.name } },
      apply: async () => {
        await table.delete(id);
      },
    },
    clockOf(ctx)
  );
  return { success: true as const };
}
```

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): expense, income and category writes saved locally and queued

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: 9 new tests pass.

---

## Task 10: Hooks, the first-sync gate, and the "needs internet" note (POS)

**Files:**
- Create: `src/hooks/use-money-data.ts`, `src/hooks/use-money-writes.ts`, `src/hooks/use-is-offline.ts`, `src/components/offline/data-gate.tsx`, `src/components/offline/needs-internet-note.tsx`
- Modify: `src/locales/{en,fr,ar}/sync.json`

- [ ] **Step 1: Live local data** — `src/hooks/use-money-data.ts`

```ts
"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useSync } from "@/context/sync-context";
import { roundMoney } from "@/lib/money";
import { buildCustomerDetail, buildDebtsOverview, buildStatementDto } from "@/lib/offline/customer-ledger";
import { getMeta } from "@/lib/offline/db";
import { peopleOf, toCategories, toExpenses, toIncomeEntries } from "@/lib/offline/finance-data";
import { localToCustomer } from "@/lib/offline/till-data";

/*
 * What the daily-money screens read: this PC's copy of the store's data, live (the screen updates the
 * moment a write is saved or a pull lands). `ready` is false until the first sync has filled the copy.
 */

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** The customer list and the total owed. */
export function useCustomersData() {
  const { db } = useSync();
  const local = useLiveQuery(async () => (db ? { customers: await db.customers.toArray(), synced: !!(await getMeta<string>(db, "cursor")) } : undefined), [db]);
  return useMemo(() => {
    if (!local) return { loading: true, ready: false, customers: [], totalDebt: 0 };
    const customers = local.customers.map(localToCustomer).sort(byName);
    const totalDebt = roundMoney(customers.reduce((sum, c) => sum + (c.balance > 0 ? c.balance : 0), 0));
    return { loading: false, ready: local.synced, customers, totalDebt };
  }, [local]);
}

/** Everything one customer's pages need (detail and statement). */
function useCustomerRows(customerId: string | null) {
  const { db } = useSync();
  return useLiveQuery(async () => {
    if (!db || !customerId) return undefined;
    return {
      synced: !!(await getMeta<string>(db, "cursor")),
      customer: (await db.customers.get(customerId)) ?? null,
      payments: await db.customerPayments.where("customer_id").equals(customerId).toArray(),
      sales: await db.customerSales.where("customer_id").equals(customerId).toArray(),
      localSales: await db.sales.filter((s) => s.customerId === customerId).toArray(),
      repairs: await db.customerRepairs.where("customer_id").equals(customerId).toArray(),
      settings: await db.settings.get(db.storeId),
    };
  }, [db, customerId]);
}

export function useCustomerDetail(customerId: string | null) {
  const rows = useCustomerRows(customerId);
  return useMemo(() => {
    if (!rows) return { loading: true, ready: false, notFound: false, customer: null, shopName: null as string | null };
    if (!rows.customer) return { loading: false, ready: rows.synced, notFound: rows.synced, customer: null, shopName: null as string | null };
    const { customer, shopName } = buildCustomerDetail({ ...rows, customer: rows.customer, shopName: rows.settings?.name ?? null });
    return { loading: false, ready: rows.synced, notFound: false, customer, shopName };
  }, [rows]);
}

/** The printable statement. `from` / `to` are `YYYY-MM-DD` (both ends inclusive), "" = open. */
export function useStatement(customerId: string | null, from: string, to: string) {
  const rows = useCustomerRows(customerId);
  return useMemo(() => {
    if (!rows) return { loading: true, ready: false, notFound: false, customer: null, statement: null };
    if (!rows.customer) return { loading: false, ready: rows.synced, notFound: rows.synced, customer: null, statement: null };
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const statement = buildStatementDto({
      ...rows,
      customer: rows.customer,
      from: day.test(from) ? `${from}T00:00:00.000Z` : null,
      to: day.test(to) ? `${to}T23:59:59.999Z` : null,
    });
    const { customer } = buildCustomerDetail({ ...rows, customer: rows.customer, shopName: rows.settings?.name ?? null });
    return { loading: false, ready: rows.synced, notFound: false, customer, statement };
  }, [rows, from, to]);
}

/** Who owes the shop (aged) and what the shop owes its suppliers. */
export function useDebts() {
  const { db } = useSync();
  const rows = useLiveQuery(
    async () =>
      db
        ? {
            synced: !!(await getMeta<string>(db, "cursor")),
            customers: await db.customers.toArray(),
            sales: await db.customerSales.toArray(),
            localSales: await db.sales.filter((s) => !!s.customerId && s.paymentType === "CREDIT").toArray(),
            repairs: await db.customerRepairs.toArray(),
            payments: await db.customerPayments.toArray(),
            suppliers: await db.debtSuppliers.toArray(),
            settings: await db.settings.get(db.storeId),
          }
        : undefined,
    [db]
  );
  return useMemo(() => {
    if (!rows) return { loading: true, ready: false, overview: null };
    return { loading: false, ready: rows.synced, overview: buildDebtsOverview({ ...rows, shopName: rows.settings?.name ?? null }) };
  }, [rows]);
}

/** Expenses (or other income) with their categories, and the people totals both screens show. */
export function useFinanceData(type: "expense" | "income") {
  const { db } = useSync();
  const rows = useLiveQuery(
    async () =>
      db
        ? {
            synced: !!(await getMeta<string>(db, "cursor")),
            expenses: await db.expenses.toArray(),
            income: await db.income.toArray(),
            categories: await (type === "expense" ? db.expenseCategories : db.incomeCategories).toArray(),
          }
        : undefined,
    [db, type]
  );
  return useMemo(() => {
    if (!rows) return { loading: true, ready: false, expenses: [], entries: [], categories: [], people: [] };
    return {
      loading: false,
      ready: rows.synced,
      expenses: type === "expense" ? toExpenses(rows.expenses, rows.categories) : [],
      entries: type === "income" ? toIncomeEntries(rows.income, rows.categories) : [],
      categories: toCategories(rows.categories),
      people: peopleOf(rows.income, rows.expenses),
    };
  }, [rows, type]);
}
```

- [ ] **Step 2: The writes, bound to the signed-in user** — `src/hooks/use-money-writes.ts`

```ts
"use client";

import { useMemo } from "react";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";
import * as customer from "@/lib/offline/customer-writes";
import * as finance from "@/lib/offline/finance-writes";
import type { Translate, WriteCtx } from "@/lib/offline/write-ctx";

type Values = Record<string, unknown>;

/**
 * The write functions of the daily-money screens, same names and result shapes as the old server
 * actions. Each saves locally, queues the operation, and asks the sync engine to send it now.
 */
export function useMoneyWrites() {
  const { db, syncNow } = useSync();
  const { user } = useAuth();
  const { t } = useTranslation();
  const staffId = user?.staff?.id ?? null;
  const userName = user?.name ?? "";
  const role = user?.posRole ?? null;

  return useMemo(() => {
    const notReady = { error: t("pos.tillNotReady"), message: t("pos.tillNotReady") };
    const run =
      <A extends unknown[], R>(fn: (ctx: WriteCtx, ...args: A) => Promise<R>) =>
      async (...args: A): Promise<R> => {
        if (!db) return notReady as unknown as R;
        const out = await fn({ db, staffId, userName, role, t: t as unknown as Translate }, ...args);
        syncNow();
        return out;
      };
    return {
      upsertCustomer: run(customer.upsertCustomer),
      deleteCustomer: run(customer.deleteCustomer),
      addPayment: run(customer.addPayment),
      writeOffDebt: run(customer.writeOffDebt),
      voidPayment: run(customer.voidPayment),
      markCustomerReminded: run(customer.markCustomerReminded),
      upsertExpense: run((ctx, values: Values) => finance.upsertEntry(ctx, "expense", values)),
      deleteExpense: run((ctx, id: string) => finance.deleteEntry(ctx, "expense", id)),
      upsertExpenseCategory: run((ctx, values: Values) => finance.upsertCategory(ctx, "expense", values)),
      deleteExpenseCategory: run((ctx, id: string) => finance.deleteCategory(ctx, "expense", id)),
      upsertIncomeEntry: run((ctx, values: Values) => finance.upsertEntry(ctx, "income", values)),
      deleteIncomeEntry: run((ctx, id: string) => finance.deleteEntry(ctx, "income", id)),
      upsertIncomeCategory: run((ctx, values: Values) => finance.upsertCategory(ctx, "income", values)),
      deleteIncomeCategory: run((ctx, id: string) => finance.deleteCategory(ctx, "income", id)),
    };
  }, [db, syncNow, staffId, userName, role, t]);
}
```

- [ ] **Step 3: Offline flag** — `src/hooks/use-is-offline.ts`

```ts
"use client";

import { useSync } from "@/context/sync-context";

/** True only when Blink could not be reached (not while the first check is still running). */
export function useIsOffline(): boolean {
  return useSync().state.connectivity === "offline";
}
```

- [ ] **Step 4: The gate and the note**

`src/components/offline/data-gate.tsx`

```tsx
"use client";

import type { ReactNode } from "react";
import { Loader2, PackageSearch } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";

/**
 * Shows the screen once this PC holds a copy of the store's data. A till that has never synced has
 * nothing to show: it says so and offers to try again (same wording as the sales screen).
 */
export function DataGate({ loading, ready, children }: { loading: boolean; ready: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  const { syncNow } = useSync();
  if (loading) {
    return (
      <div className="flex h-[calc(100vh-64px)] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  if (!ready) {
    return (
      <div className="flex h-[calc(100vh-64px)] flex-col items-center justify-center gap-3 p-6 text-center">
        <PackageSearch className="h-10 w-10 text-muted-foreground" aria-hidden />
        <h2 className="font-poppins text-lg font-semibold">{t("pos.firstSyncTitle")}</h2>
        <p className="max-w-sm text-sm text-muted-foreground">{t("pos.firstSyncBody")}</p>
        <Button onClick={syncNow}>{t("pos.firstSyncRetry")}</Button>
      </div>
    );
  }
  return <>{children}</>;
}
```

`src/components/offline/needs-internet-note.tsx`

```tsx
"use client";

import { WifiOff } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";

/** A short, calm explanation next to a button that cannot work without the internet. `messageKey` is a `sync.needsInternet.*` key. */
export function NeedsInternetNote({ messageKey }: { messageKey: string }) {
  const { t } = useTranslation();
  return (
    <p className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground" role="status">
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{t(messageKey)}</span>
    </p>
  );
}
```

- [ ] **Step 5: Texts** — add before the final `}` of each `src/locales/{en,fr,ar}/sync.json` (mind the comma after the previous last entry).

`en`:
```json
    "sync.needsInternet.remind": "Sending a reminder needs an internet connection.",
    "sync.money.customerNotFound": "Customer not found on this PC.",
    "sync.money.err.not_found": "This record is no longer on this PC.",
    "sync.money.err.email_taken": "Another customer already uses this email.",
    "sync.money.err.has_balance": "Cannot delete a customer with an outstanding balance.",
    "sync.money.err.has_history": "Cannot delete a customer with existing sales.",
    "sync.money.err.amount_exceeds_balance": "You cannot write off more than the customer owes ({{balance}}).",
    "sync.money.err.already_voided": "This entry has already been voided.",
    "sync.money.err.role_denied": "You are not allowed to do this.",
    "sync.money.err.category_not_found": "Category not found.",
    "sync.money.err.category_duplicate": "A category with this name already exists.",
    "sync.money.err.category_in_use": "Cannot delete a category that is in use."
```
`fr`:
```json
    "sync.needsInternet.remind": "L'envoi d'un rappel nécessite une connexion internet.",
    "sync.money.customerNotFound": "Client introuvable sur ce PC.",
    "sync.money.err.not_found": "Cet enregistrement n'est plus sur ce PC.",
    "sync.money.err.email_taken": "Un autre client utilise déjà cet e-mail.",
    "sync.money.err.has_balance": "Impossible de supprimer un client qui a un solde à payer.",
    "sync.money.err.has_history": "Impossible de supprimer un client qui a des ventes.",
    "sync.money.err.amount_exceeds_balance": "Vous ne pouvez pas annuler plus que ce que le client doit ({{balance}}).",
    "sync.money.err.already_voided": "Cette écriture est déjà annulée.",
    "sync.money.err.role_denied": "Vous n'avez pas le droit de faire cela.",
    "sync.money.err.category_not_found": "Catégorie introuvable.",
    "sync.money.err.category_duplicate": "Une catégorie portant ce nom existe déjà.",
    "sync.money.err.category_in_use": "Impossible de supprimer une catégorie utilisée."
```
`ar`:
```json
    "sync.needsInternet.remind": "إرسال تذكير يحتاج إلى اتصال بالانترنيت.",
    "sync.money.customerNotFound": "الزبون غير موجود على هذا الحاسوب.",
    "sync.money.err.not_found": "هذا السجل لم يعد موجوداً على هذا الحاسوب.",
    "sync.money.err.email_taken": "زبون آخر يستعمل هذا البريد الإلكتروني.",
    "sync.money.err.has_balance": "لا يمكن حذف زبون عليه دين.",
    "sync.money.err.has_history": "لا يمكن حذف زبون لديه مبيعات.",
    "sync.money.err.amount_exceeds_balance": "لا يمكنك شطب أكثر مما يدين به الزبون ({{balance}}).",
    "sync.money.err.already_voided": "تم إلغاء هذا القيد من قبل.",
    "sync.money.err.role_denied": "غير مسموح لك بهذا الإجراء.",
    "sync.money.err.category_not_found": "الصنف غير موجود.",
    "sync.money.err.category_duplicate": "يوجد صنف بهذا الاسم من قبل.",
    "sync.money.err.category_in_use": "لا يمكن حذف صنف مستعمل."
```

- [ ] **Step 6: Verify and commit**

```bash
npm run typecheck && npm run lint
git add -A && git commit -m "feat(offline): live local data, bound write functions and the first-sync gate for daily money

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
(`pos.firstSyncTitle`, `pos.firstSyncBody`, `pos.firstSyncRetry` and `pos.tillNotReady` already exist from Stage 1A.)

---

## Task 11: Customer screens read and write locally (POS)

The three customer pages become thin (no shop data in the server-rendered HTML); small client containers read the local copy and hand it to the components that already exist, so those components keep their props. Only their submit calls change.

**Files:**
- Create: `src/components/customers/customers-page-container.tsx`, `customer-detail-container.tsx`, `customer-statement-container.tsx`
- Modify: `src/app/customers/page.tsx`, `src/app/customers/[id]/page.tsx`, `src/app/customers/[id]/statement/page.tsx`, `src/components/customers/{customer-form,customer-table,payment-sheet,write-off-sheet,void-payment-dialog}.tsx`, `src/components/debts/reminder-menu.tsx`
- Delete: `src/app/customers/actions.ts`

- [ ] **Step 1: Containers**

`src/components/customers/customers-page-container.tsx`

```tsx
"use client";

import { CustomersPageClient } from "@/components/customers/customers-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useCustomersData } from "@/hooks/use-money-data";

/** The customer list, from this PC's copy. */
export function CustomersPageContainer() {
  const data = useCustomersData();
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      <CustomersPageClient initialCustomers={data.customers} totalDebt={data.totalDebt} />
    </DataGate>
  );
}
```

`src/components/customers/customer-detail-container.tsx`

```tsx
"use client";

import { CustomerDetailPageClient } from "@/components/customers/customer-detail-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useCustomerDetail } from "@/hooks/use-money-data";
import { useRouteId } from "@/hooks/use-route-id";
import { useTranslation } from "@/hooks/use-translation";

/**
 * One customer, from this PC's copy. The id comes from the URL (`usePathname`), never from the page's
 * params: offline, this page may be served from another customer's cached shell.
 */
export function CustomerDetailContainer() {
  const { t } = useTranslation();
  const id = useRouteId("/customers");
  const detail = useCustomerDetail(id);
  return (
    <DataGate loading={detail.loading} ready={detail.ready}>
      {detail.customer ? (
        <CustomerDetailPageClient initialCustomer={detail.customer} shopName={detail.shopName} />
      ) : (
        <div className="p-4">{t("sync.money.customerNotFound")}</div>
      )}
    </DataGate>
  );
}
```

`src/components/customers/customer-statement-container.tsx`

```tsx
"use client";

import { useSearchParams } from "next/navigation";

import { CustomerStatement } from "@/components/debts/customer-statement";
import { DataGate } from "@/components/offline/data-gate";
import { useStatement } from "@/hooks/use-money-data";
import { useRouteId } from "@/hooks/use-route-id";
import { useTranslation } from "@/hooks/use-translation";

/** The printable account statement, built on this PC. `?from=YYYY-MM-DD&to=…` narrows it. */
export function CustomerStatementContainer() {
  const { t } = useTranslation();
  const id = useRouteId("/customers");
  const params = useSearchParams();
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const data = useStatement(id, from, to);
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      {data.customer && data.statement ? (
        <CustomerStatement customer={data.customer} statement={data.statement} from={from} to={to} />
      ) : (
        <div className="p-4">{t("sync.money.customerNotFound")}</div>
      )}
    </DataGate>
  );
}
```

- [ ] **Step 2: Thin pages** — replace the three files.

`src/app/customers/page.tsx`

```tsx
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CustomersPageContainer } from "@/components/customers/customers-page-container";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/auth";

/** Thin page: no shop data is rendered on the server (the container reads this PC's copy), so the shell can be cached. */
export default async function CustomersPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <CustomersPageContainer />
      </MainLayout>
    </AuthGuard>
  );
}
```

`src/app/customers/[id]/page.tsx`

```tsx
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CustomerDetailContainer } from "@/components/customers/customer-detail-container";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/auth";

/** Thin page. It does not read `params`: the container takes the id from the URL, so one cached shell serves every customer. */
export default async function CustomerDetailPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <CustomerDetailContainer />
      </MainLayout>
    </AuthGuard>
  );
}
```

`src/app/customers/[id]/statement/page.tsx`

```tsx
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { CustomerStatementContainer } from "@/components/customers/customer-statement-container";
import { getSession } from "@/lib/auth";

/**
 * A printable account statement to hand or send to a customer. Rendered without the app shell so it
 * prints as a clean A4 page. Thin page: the statement is built on this PC from the local copy.
 */
export default async function CustomerStatementPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <CustomerStatementContainer />
    </AuthGuard>
  );
}
```

- [ ] **Step 3: Components call the local writes.** In each file below make exactly these changes.

`src/components/customers/customer-form.tsx` — remove `import { upsertCustomer } from "@/app/customers/actions";`, add `import { useMoneyWrites } from "@/hooks/use-money-writes";`, add `const writes = useMoneyWrites();` right after `const { toast } = useToast();`, and replace

```tsx
    const result = await upsertCustomer(formData);
```
with
```tsx
    const result = await writes.upsertCustomer(Object.fromEntries(formData.entries()));
```

`src/components/customers/customer-table.tsx` — replace `import { deleteCustomer } from "@/app/customers/actions";` with `import { useMoneyWrites } from "@/hooks/use-money-writes";`, add `const writes = useMoneyWrites();` after `const { formatCurrency } = useCurrency();`, and replace `const result = await deleteCustomer(selectedCustomer.id);` with `const result = await writes.deleteCustomer(selectedCustomer.id);`.

`src/components/customers/payment-sheet.tsx` — replace `import { addPayment } from "@/app/customers/actions";` with the `useMoneyWrites` import, add `const writes = useMoneyWrites();` after `const { toast } = useToast();`, and replace `const result = await addPayment(formData);` with `const result = await writes.addPayment(Object.fromEntries(formData.entries()));`.

`src/components/customers/write-off-sheet.tsx` — replace `import { writeOffDebt } from "@/app/customers/actions";` with the `useMoneyWrites` import, add `const writes = useMoneyWrites();` after `const { toast } = useToast();`, and replace `await writeOffDebt({ customerId: customer.id, amount: value, reason })` with `await writes.writeOffDebt({ customerId: customer.id, amount: value, reason })`.

`src/components/customers/void-payment-dialog.tsx` — replace `import { voidPayment } from "@/app/customers/actions";` with the `useMoneyWrites` import, add `const writes = useMoneyWrites();` after `const { toast } = useToast();`, and replace `await voidPayment({ paymentId: payment.id, reason })` with `await writes.voidPayment({ paymentId: payment.id, reason })`.

`src/components/debts/reminder-menu.tsx` — replace `import { markCustomerReminded } from "@/app/customers/actions";` with

```tsx
import { NeedsInternetNote } from "@/components/offline/needs-internet-note";
import { useIsOffline } from "@/hooks/use-is-offline";
import { useMoneyWrites } from "@/hooks/use-money-writes";
```
Remove `import { useRouter } from "next/navigation";` and `const router = useRouter();`; add after `const { formatCurrency } = useCurrency();`:
```tsx
  const writes = useMoneyWrites();
  // WhatsApp / SMS links need the internet; the statement and the "reminded" mark do not.
  const offline = useIsOffline();
```
Replace `send` with
```tsx
  const send = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
    void writes.markCustomerReminded(customer.id);
  };
```
Change the two items' `disabled={!whatsappNumber}` / `disabled={!smsNumber}` to `disabled={offline || !whatsappNumber}` / `disabled={offline || !smsNumber}`, and directly after the `{!customer.phone && (…)}` paragraph add
```tsx
        {offline && <NeedsInternetNote messageKey="sync.needsInternet.remind" />}
```

If TypeScript says a property does not exist on a union member (`result.errors` / `result.message`), narrow the same way the old code did, with `"errors" in result`.

- [ ] **Step 4: Remove the old actions** — `grep -rn "app/customers/actions\|from \"\.\./actions\"" src/app/customers src/components` must show nothing. Then `git rm src/app/customers/actions.ts`. (`getCustomerById`, `getCustomers`, `getCustomerStatement` and every write are replaced; nothing else imported them — checked while writing this plan.)

- [ ] **Step 5: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(customers): customer screens read this PC's copy and write through the queue

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 12: The debts page reads the local copy (POS)

The aging, the buckets and the supplier balances are computed on the till (`buildDebtsOverview`, Task 7); the page component is unchanged apart from where its types come from.

**Files:**
- Create: `src/components/debts/debts-page-container.tsx`
- Modify: `src/app/debts/page.tsx`, `src/components/debts/debts-page-client.tsx`
- Delete: `src/app/debts/actions.ts`

- [ ] **Step 1: Container** — `src/components/debts/debts-page-container.tsx`

```tsx
"use client";

import { DebtsPageClient } from "@/components/debts/debts-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useDebts } from "@/hooks/use-money-data";

/** Who owes the shop, aged, and what the shop owes its suppliers — computed on this PC. */
export function DebtsPageContainer() {
  const data = useDebts();
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      {data.overview && <DebtsPageClient overview={data.overview} />}
    </DataGate>
  );
}
```

- [ ] **Step 2: Thin page** — replace `src/app/debts/page.tsx`

```tsx
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { DebtsPageContainer } from "@/components/debts/debts-page-container";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/auth";

/** Thin page: the overview is built from this PC's copy, so the shell can be cached. */
export default async function DebtsPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <DebtsPageContainer />
      </MainLayout>
    </AuthGuard>
  );
}
```

- [ ] **Step 3: Types move** — `src/components/debts/debts-page-client.tsx`: replace
`import type { CustomerDebtRow, DebtsOverview } from "@/app/debts/actions";`
with
`import type { CustomerDebtRow, DebtsOverview } from "@/lib/offline/customer-ledger";`.
Then `grep -rn "app/debts/actions" src` must show nothing; `git rm src/app/debts/actions.ts`.

- [ ] **Step 4: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(debts): the debts page is built from this PC's copy

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 13: Expenses and income read and write locally (POS)

**Files:**
- Create: `src/components/expenses/expenses-page-container.tsx`, `src/components/income/income-page-container.tsx`
- Modify: `src/app/expenses/page.tsx`, `src/app/income/page.tsx`, `src/components/expenses/{expense-form,expense-table,expense-category-manager}.tsx`, `src/components/income/{income-form,income-table,income-category-manager}.tsx`
- Delete: `src/app/expenses/actions.ts`, `src/app/income/actions.ts`

- [ ] **Step 1: Containers**

`src/components/expenses/expenses-page-container.tsx`

```tsx
"use client";

import { ExpensesPageClient } from "@/components/expenses/expenses-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useFinanceData } from "@/hooks/use-money-data";

/** Expenses, their categories and the people totals, from this PC's copy. */
export function ExpensesPageContainer() {
  const data = useFinanceData("expense");
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      <ExpensesPageClient initialExpenses={data.expenses} initialCategories={data.categories} people={data.people} />
    </DataGate>
  );
}
```

`src/components/income/income-page-container.tsx`

```tsx
"use client";

import { IncomePageClient } from "@/components/income/income-page-client";
import { DataGate } from "@/components/offline/data-gate";
import { useFinanceData } from "@/hooks/use-money-data";

/** Other income, its categories and the people totals, from this PC's copy. */
export function IncomePageContainer() {
  const data = useFinanceData("income");
  return (
    <DataGate loading={data.loading} ready={data.ready}>
      <IncomePageClient initialEntries={data.entries} initialCategories={data.categories} people={data.people} />
    </DataGate>
  );
}
```

- [ ] **Step 2: Thin pages** — replace both.

`src/app/expenses/page.tsx`

```tsx
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { ExpensesPageContainer } from "@/components/expenses/expenses-page-container";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/auth";

/** Thin page: the list is read from this PC's copy, so the shell can be cached. */
export default async function ExpensesPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <ExpensesPageContainer />
      </MainLayout>
    </AuthGuard>
  );
}
```

`src/app/income/page.tsx`

```tsx
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { IncomePageContainer } from "@/components/income/income-page-container";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/auth";

/** Thin page: the list is read from this PC's copy, so the shell can be cached. */
export default async function IncomePage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <IncomePageContainer />
      </MainLayout>
    </AuthGuard>
  );
}
```

- [ ] **Step 3: Components call the local writes.** In each file: replace the `@/app/{expenses,income}/actions` import with `import { useMoneyWrites } from "@/hooks/use-money-writes";`, add `const writes = useMoneyWrites();` right after the existing `const { toast } = useToast();`, and change the calls:

| File | Replace | With |
|---|---|---|
| `expenses/expense-form.tsx` | `await upsertExpense(formData)` | `await writes.upsertExpense(Object.fromEntries(formData.entries()))` |
| `expenses/expense-table.tsx` | `await deleteExpense(selectedExpense.id)` | `await writes.deleteExpense(selectedExpense.id)` |
| `expenses/expense-category-manager.tsx` | `await upsertExpenseCategory(formData)` | `await writes.upsertExpenseCategory(Object.fromEntries(formData.entries()))` |
| same file | `await deleteExpenseCategory(selectedCategory.id)` | `await writes.deleteExpenseCategory(selectedCategory.id)` |
| `income/income-form.tsx` | `await upsertIncomeEntry(formData)` | `await writes.upsertIncomeEntry(Object.fromEntries(formData.entries()))` |
| `income/income-table.tsx` | `await deleteIncomeEntry(selectedEntry.id)` | `await writes.deleteIncomeEntry(selectedEntry.id)` |
| `income/income-category-manager.tsx` | `await upsertIncomeCategory(formData)` | `await writes.upsertIncomeCategory(Object.fromEntries(formData.entries()))` |
| same file | `await deleteIncomeCategory(selectedCategory.id)` | `await writes.deleteIncomeCategory(selectedCategory.id)` |

(`expense-form` and `income-form` already build their FormData with ISO dates, which `ExpenseSchema` / `IncomeEntrySchema` coerce back to a `Date`.)

- [ ] **Step 4: Remove the old actions** — `grep -rn "app/expenses/actions\|app/income/actions\|from \"\.\./expenses/actions\"" src` must show nothing (`getPersonTotals` was only used by the two pages replaced here). `git rm src/app/expenses/actions.ts src/app/income/actions.ts`.

- [ ] **Step 5: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(finance): expenses and income read this PC's copy and write through the queue

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 14: Cache the six page shells (POS, test first)

Stage 1A cached `/pos` with an exact-path set. This stage adds four list pages and two detail routes. Spike rules 2–3: the cache key is path + kind of request, ignoring `_rsc`; every `/customers/<id>` document is answered with the ONE cached shell of its kind, and that shell must have been cached once while online, so the till fetches the shells after its first sync.

**Files:**
- Create: `src/lib/offline/thin-pages.ts`, `src/lib/offline/warm-shells.ts`, `src/lib/offline/__tests__/thin-pages.test.ts`
- Modify: `src/app/sw.ts`, `src/context/sync-context.tsx`

- [ ] **Step 1: Failing tests** — `src/lib/offline/__tests__/thin-pages.test.ts`

```ts
import { describe, expect, it, vi } from "vitest";

import { shellKeyOf, SHELL_WARM_PATHS } from "@/lib/offline/thin-pages";
import { warmShells } from "@/lib/offline/warm-shells";

describe("shellKeyOf", () => {
  it("caches the list pages under their own path", () => {
    for (const p of ["/pos", "/customers", "/debts", "/expenses", "/income"]) expect(shellKeyOf(p)).toBe(p);
    expect(shellKeyOf("/customers/")).toBe("/customers");
  });
  it("answers every customer with one shell, and the statement with another", () => {
    expect(shellKeyOf("/customers/6f1c")).toBe("/customers/[id]");
    expect(shellKeyOf("/customers/other-id")).toBe("/customers/[id]");
    expect(shellKeyOf("/customers/6f1c/statement")).toBe("/customers/[id]/statement");
  });
  it("leaves every other page to the network", () => {
    for (const p of ["/inventory", "/customers/6f1c/other", "/suppliers/1", "/api/session", "/"]) expect(shellKeyOf(p)).toBeNull();
  });
  it("every page the till warms is one it caches", () => {
    for (const p of SHELL_WARM_PATHS) expect(shellKeyOf(p)).not.toBeNull();
  });
});

describe("warmShells", () => {
  it("fetches each shell once and counts the answers, whatever fails", async () => {
    const fetcher = vi.fn(async (path: string) => {
      if (path === "/debts") throw new Error("offline");
      return { ok: path !== "/income" } as Response;
    });
    const ok = await warmShells(fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(SHELL_WARM_PATHS.length);
    expect(ok).toBe(SHELL_WARM_PATHS.length - 2);
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline/__tests__/thin-pages.test.ts`.

- [ ] **Step 3: Implement**

`src/lib/offline/thin-pages.ts`

```ts
/**
 * Thin pages: their server-rendered HTML holds no shop data (they read the local database), so the
 * service worker may cache their shell and serve it with no internet.
 * ONLY add a path here once its page is thin (and, for an item page, reads its id with `usePathname`).
 */
const EXACT = new Set(["/pos", "/customers", "/debts", "/expenses", "/income"]);
const ITEM_PAGES: { test: RegExp; key: string }[] = [
  { test: /^\/customers\/[^/]+$/, key: "/customers/[id]" },
  { test: /^\/customers\/[^/]+\/statement$/, key: "/customers/[id]/statement" },
];

/** The key one page's shell is cached under; null = not a thin page (always the network). */
export function shellKeyOf(pathname: string): string | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (EXACT.has(path)) return path;
  return ITEM_PAGES.find((p) => p.test.test(path))?.key ?? null;
}

/** Fetched once per session, online, so each shell is in the cache before the internet goes. "shell" stands for any id. */
export const SHELL_WARM_PATHS = ["/pos", "/customers", "/customers/shell", "/customers/shell/statement", "/debts", "/expenses", "/income"];
```

`src/lib/offline/warm-shells.ts`

```ts
import { SHELL_WARM_PATHS } from "@/lib/offline/thin-pages";

/**
 * Fetches each thin page once while online, so the service worker has its shell cached. Returns how many
 * answered. Never throws: offline or signed out, the next session tries again.
 */
export async function warmShells(fetcher: typeof fetch = fetch, paths: string[] = SHELL_WARM_PATHS): Promise<number> {
  let ok = 0;
  for (const path of paths) {
    try {
      const res = await fetcher(path, { credentials: "same-origin", headers: { Accept: "text/html" } });
      if (res.ok) ok++;
    } catch {
      // The service worker keeps what it already has.
    }
  }
  return ok;
}
```

- [ ] **Step 4: The service worker** — `src/app/sw.ts` (the Stage 1A code). Add `import { shellKeyOf } from "../lib/offline/thin-pages";`. Delete

```ts
const THIN_PAGES = new Set(["/pos"]);
```
and its comment block (the rule now lives in `thin-pages.ts`). In `shellStrategy`'s plugin replace

```ts
        return url.origin + url.pathname + shellKind(request);
```
with
```ts
        // Every customer's page shares one cached shell: key it by the route, not by the id.
        return url.origin + (shellKeyOf(url.pathname) ?? url.pathname) + shellKind(request);
```
and in `runtimeCaching` replace the first entry's matcher

```ts
    { matcher: ({ url, sameOrigin, request }) => sameOrigin && request.method === "GET" && THIN_PAGES.has(url.pathname), handler: shellStrategy },
```
with
```ts
    { matcher: ({ url, sameOrigin, request }) => sameOrigin && request.method === "GET" && shellKeyOf(url.pathname) !== null, handler: shellStrategy },
```

- [ ] **Step 5: Warm the shells after the first sync** — `src/context/sync-context.tsx`: add `import { warmShells } from "@/lib/offline/warm-shells";` and, after the effect that toasts when the connection drops or returns, add

```tsx
  // Once per app start, after a sync has succeeded, fetch the thin pages so their shells are cached
  // while there is still internet (an item page is served from the one shell of its kind).
  const warmed = useRef(false);
  useEffect(() => {
    if (warmed.current || state.connectivity !== "online" || !state.lastSyncAt) return;
    warmed.current = true;
    void warmShells();
  }, [state.connectivity, state.lastSyncAt]);
```

- [ ] **Step 6: Verify and commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint && npm run build
git add -A && git commit -m "feat(offline): cache the shells of the customer, debts, expenses and income pages

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: 5 new tests pass. After the build, `public/sw.js` (generated) mentions `page-shells`.

---

## Task 15: Review items for the new kinds, and "Keep mine" (POS, test first)

Stage 1B built the review list (`issueText`, `ReviewList`, `resolveReviewItem`). This task teaches it the nine new kinds the server now raises and adds the one action Stage 1B left out: for an edit that clashed with a change made elsewhere, **Keep theirs** (the server value is already in place: just mark it checked) or **Keep mine** (queue a fresh edit based on the server's value, then mark it checked).

Kinds: `edit_conflict`, `delete_skipped`, `balance_negative`, `writeoff_clamped`, `writeoff_not_needed`, `customer_merged`, `customer_same_phone`, `category_merged`, `op_rejected`.

**Files:**
- Create: `src/lib/offline/keep-mine.ts`, `src/components/sync/keep-mine-button.tsx`, `src/lib/offline/__tests__/keep-mine.test.ts`
- Modify: `src/lib/sync-issue-text.ts`, `src/lib/__tests__/sync-issue-text.test.ts`, `src/components/sync/review-list.tsx`, `src/hooks/use-money-writes.ts`, `src/locales/{en,fr,ar}/sync.json`

- [ ] **Step 1: Failing tests**

In `src/lib/__tests__/sync-issue-text.test.ts`: change the import to `import { formatLineVars, issueText } from "@/lib/sync-issue-text";`, in the first test's `toEqual({ key: "sync.review.kind.price_differs", … })` add `href: null, keepMine: null,` beside `receiptNo`/`saleId`, and append:

```ts
describe("issueText — daily money", () => {
  it("an edit that clashed shows both values, and what Keep mine would re-send", () => {
    const t = issueText({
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
    const t = issueText({ kind: "edit_conflict", details: { entity: "expense", id: "e1", label: "Lamp", fields: [{ field: "category_id", mine: "k1", theirs: "k2", base: "k0", mine_label: "Rent", theirs_label: "Bills" }] } });
    expect(t.lines[0].vars).toMatchObject({ field: "category_id", mine: "Rent", theirs: "Bills" });
    expect(t.href).toBe("/expenses?expense=e1");
  });
  it("says why a delete was skipped", () => {
    expect(issueText({ kind: "delete_skipped", details: { entity: "customer", id: "c1", label: "Karim", reason: "has_balance" } }).lines).toEqual([{ key: "sync.review.line.delete.has_balance", vars: { label: "Karim" } }]);
  });
  it("covers the payment kinds", () => {
    expect(issueText({ kind: "balance_negative", details: { customer_id: "c1", name: "Karim", balance: -60 } })).toMatchObject({ href: "/customers/c1", lines: [{ key: "sync.review.line.negative", vars: { name: "Karim", balance: -60 } }] });
    expect(issueText({ kind: "writeoff_clamped", details: { customer_id: "c1", name: "Karim", asked: 80, applied: 50 } }).lines[0]).toEqual({ key: "sync.review.line.clamped", vars: { name: "Karim", asked: 80, applied: 50 } });
    expect(issueText({ kind: "writeoff_not_needed", details: { customer_id: "c1", name: "Karim" } }).lines[0].key).toBe("sync.review.line.not_needed");
  });
  it("covers the information kinds", () => {
    expect(issueText({ kind: "customer_merged", details: { customer_id: "c1", name: "Karim" } }).lines[0]).toEqual({ key: "sync.review.line.merged", vars: { name: "Karim" } });
    expect(issueText({ kind: "customer_same_phone", details: { customer_id: "c2", name: "Karim senior", other_name: "Karim" } }).lines[0]).toEqual({ key: "sync.review.line.same_phone", vars: { name: "Karim senior", other: "Karim" } });
    expect(issueText({ kind: "category_merged", details: { name: "Rent" } }).lines[0]).toEqual({ key: "sync.review.line.category_merged", vars: { name: "Rent" } });
  });
  it("a refused operation says what was lost", () => {
    expect(issueText({ kind: "op_rejected", details: { op_kind: "customer.payment", reason: "customer_not_found", amount: 60, customer_id: "c1" } }).lines).toEqual([
      { key: "sync.review.line.rejected_amount", vars: { what: "sync.review.op.payment", reason: "sync.review.reason.customer_not_found", amount: 60 } },
    ]);
    expect(issueText({ kind: "op_rejected", details: { op_kind: "expense.update", reason: "weird" } }).lines).toEqual([
      { key: "sync.review.line.rejected", vars: { what: "sync.review.op.expense", reason: "sync.review.reason.other" } },
    ]);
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
```

`src/lib/offline/__tests__/keep-mine.test.ts`

```ts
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
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/__tests__/sync-issue-text.test.ts src/lib/offline/__tests__/keep-mine.test.ts`.

- [ ] **Step 3: The wording** — replace `src/lib/sync-issue-text.ts` with (everything Stage 1B had is kept):

```ts
/** What a review item says, as translation keys + values (the component formats money and translates). */
export interface KeepMine {
  entity: string;
  id: string;
  fields: { field: string; mine: unknown; theirs: unknown }[];
}
export type LineVars = Record<string, string | number | null>;
export interface IssueText {
  key: string;
  receiptNo: string | null;
  saleId: string | null;
  /** A page to open for this item (a customer, an expense…), when there is one. */
  href: string | null;
  /** For an edit that clashed: the values "Keep mine" re-sends. */
  keepMine: KeepMine | null;
  lines: { key: string; vars: LineVars }[];
}

const KNOWN = new Set([
  "price_differs", "product_deleted", "credit_limit_passed", "customer_missing", "receipt_renumbered", "late_offline",
  "edit_conflict", "delete_skipped", "balance_negative", "writeoff_clamped", "writeoff_not_needed",
  "customer_merged", "customer_same_phone", "category_merged", "op_rejected",
]);
const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0));
const str = (v: unknown) => (typeof v === "string" ? v : "");
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

const MONEY_FIELDS = new Set(["amount", "credit_limit"]);
const DATE_FIELDS = new Set(["expense_date", "entry_date"]);
const BLOCKED = new Set(["email_taken", "name_taken", "category_missing"]);
const REASONS = new Set(["customer_not_found", "not_found", "category_not_found", "pos_role_denied"]);
const OP_GROUPS: [RegExp, string][] = [
  [/^customer\.payment\.void$/, "void"],
  [/^customer\.payment$/, "payment"],
  [/^customer\.writeoff$/, "writeoff"],
  [/^customer\./, "customer"],
  [/^expense\./, "expense"],
  [/^income\./, "income"],
  [/^finance_category\./, "category"],
];

function hrefFor(entity: string, id: string): string | null {
  if (!id) return null;
  if (entity === "customer") return `/customers/${id}`;
  if (entity === "expense") return `/expenses?expense=${id}`;
  if (entity === "income") return "/income";
  if (entity === "expense_category") return "/expenses";
  if (entity === "income_category") return "/income";
  return null;
}

export function issueText(issue: { kind: string; details: Record<string, unknown> }): IssueText {
  const d = issue.details ?? {};
  const rows = Array.isArray(d.lines) ? (d.lines as Record<string, unknown>[]) : [];
  let lines: IssueText["lines"] = [];
  let href: string | null = null;
  let keepMine: KeepMine | null = null;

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
  } else if (issue.kind === "edit_conflict") {
    const entity = str(d.entity);
    const label = str(d.label);
    const fields = (Array.isArray(d.fields) ? d.fields : []).map(rec);
    href = hrefFor(entity, str(d.id));
    lines = fields.map((f) => {
      const field = str(f.field);
      const reason = str(f.reason);
      if (reason) {
        return BLOCKED.has(reason)
          ? { key: `sync.review.line.blocked.${reason}`, vars: { label, field, mine: (f.mine ?? null) as string | number | null } }
          : { key: "sync.review.line.rejected", vars: { what: "sync.review.op.other", reason: "sync.review.reason.other" } };
      }
      const kind = MONEY_FIELDS.has(field) ? "money" : DATE_FIELDS.has(field) ? "date" : "text";
      const mine = f.mine_label ?? f.mine ?? null;
      const theirs = f.theirs_label ?? f.theirs ?? null;
      return { key: "sync.review.line.edit", vars: { label, field, kind, mine: mine as string | number | null, theirs: theirs as string | number | null } };
    });
    const redo = fields.filter((f) => !str(f.reason)).map((f) => ({ field: str(f.field), mine: f.mine, theirs: f.theirs }));
    keepMine = redo.length && str(d.id) ? { entity, id: str(d.id), fields: redo } : null;
  } else if (issue.kind === "delete_skipped") {
    href = hrefFor(str(d.entity), str(d.id));
    lines = [{ key: `sync.review.line.delete.${str(d.reason) || "changed"}`, vars: { label: str(d.label) } }];
  } else if (issue.kind === "balance_negative") {
    href = hrefFor("customer", str(d.customer_id));
    lines = [{ key: "sync.review.line.negative", vars: { name: str(d.name), balance: num(d.balance) } }];
  } else if (issue.kind === "writeoff_clamped") {
    href = hrefFor("customer", str(d.customer_id));
    lines = [{ key: "sync.review.line.clamped", vars: { name: str(d.name), asked: num(d.asked), applied: num(d.applied) } }];
  } else if (issue.kind === "writeoff_not_needed") {
    href = hrefFor("customer", str(d.customer_id));
    lines = [{ key: "sync.review.line.not_needed", vars: { name: str(d.name) } }];
  } else if (issue.kind === "customer_merged") {
    href = hrefFor("customer", str(d.customer_id));
    lines = [{ key: "sync.review.line.merged", vars: { name: str(d.name) } }];
  } else if (issue.kind === "customer_same_phone") {
    href = hrefFor("customer", str(d.customer_id));
    lines = [{ key: "sync.review.line.same_phone", vars: { name: str(d.name), other: str(d.other_name) } }];
  } else if (issue.kind === "category_merged") {
    lines = [{ key: "sync.review.line.category_merged", vars: { name: str(d.name) } }];
  } else if (issue.kind === "op_rejected") {
    const group = OP_GROUPS.find(([re]) => re.test(str(d.op_kind)))?.[1] ?? "other";
    const reason = REASONS.has(str(d.reason)) ? str(d.reason) : "other";
    const vars: LineVars = { what: `sync.review.op.${group}`, reason: `sync.review.reason.${reason}` };
    href = hrefFor("customer", str(d.customer_id));
    lines = typeof d.amount === "number" ? [{ key: "sync.review.line.rejected_amount", vars: { ...vars, amount: d.amount } }] : [{ key: "sync.review.line.rejected", vars }];
  }

  return {
    key: `sync.review.kind.${KNOWN.has(issue.kind) ? issue.kind : "unknown"}`,
    receiptNo: str(d.receipt_no) || null,
    saleId: str(d.sale_id) || null,
    href,
    keepMine,
    lines,
  };
}

const MONEY_VARS = new Set(["charged", "catalog", "price", "debt", "balance", "limit", "asked", "applied", "amount"]);

/** Turns a line's raw values into what the sentence shows: money, dates, field and operation names. */
export function formatLineVars(vars: LineVars, f: { money: (n: number) => string; date: (iso: string) => string; t: (key: string) => string }): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(vars)) {
    if (k === "kind") continue;
    if (k === "field" && typeof v === "string") out[k] = f.t(`sync.review.field.${v}`);
    else if ((k === "what" || k === "reason") && typeof v === "string") out[k] = f.t(v);
    else if ((k === "mine" || k === "theirs") && (v === null || v === "")) out[k] = f.t("sync.review.empty_value");
    else if ((k === "mine" || k === "theirs") && vars.kind === "money") out[k] = f.money(Number(v));
    else if ((k === "mine" || k === "theirs") && vars.kind === "date" && typeof v === "string") out[k] = f.date(v);
    else if (MONEY_VARS.has(k) && typeof v === "number") out[k] = f.money(v);
    else out[k] = v ?? "";
  }
  return out;
}
```

- [ ] **Step 4: "Keep mine"** — `src/lib/offline/keep-mine.ts`

```ts
import type { Table } from "dexie";

import type { KeepMine } from "@/lib/sync-issue-text";
import { enqueue } from "@/lib/offline/outbox";
import { clockOf, isOwnerLike, type WriteCtx } from "@/lib/offline/write-ctx";

/** Which operation edits which kind of record, and which local table shows it. */
const KINDS: Record<string, { kind: string; idKey?: string; type?: "expense" | "income"; table: "customers" | "expenses" | "income" | "expenseCategories" | "incomeCategories"; anyRole?: boolean }> = {
  customer: { kind: "customer.update", idKey: "customer_id", table: "customers", anyRole: true },
  expense: { kind: "expense.update", idKey: "expense_id", table: "expenses" },
  income: { kind: "income.update", idKey: "income_id", table: "income" },
  expense_category: { kind: "finance_category.update", type: "expense", table: "expenseCategories" },
  income_category: { kind: "finance_category.update", type: "income", table: "incomeCategories" },
};

/**
 * The owner chose their own value in an edit that clashed with a change made elsewhere. Queue a fresh
 * edit of that field: its `base` is the value the server has now (`theirs`), so it applies. Shown at once.
 */
export async function keepMine(ctx: WriteCtx, keep: KeepMine) {
  const spec = KINDS[keep.entity];
  if (!spec) return { error: ctx.t("sync.money.err.not_found") };
  if (!spec.anyRole && !isOwnerLike(ctx.role)) return { error: ctx.t("sync.money.err.role_denied") };
  const changes: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};
  for (const f of keep.fields) {
    changes[f.field] = f.mine;
    base[f.field] = f.theirs;
  }
  const payload = spec.type ? { type: spec.type, category_id: keep.id, changes, base } : { [spec.idKey as string]: keep.id, changes, base };
  const table = ctx.db.table(spec.table) as Table<Record<string, unknown>, string>;
  await enqueue(
    ctx.db,
    {
      kind: spec.kind,
      staffId: ctx.staffId,
      payload,
      apply: async () => {
        await table.update(keep.id, changes);
      },
    },
    clockOf(ctx)
  );
  return { success: true as const };
}
```
In `src/hooks/use-money-writes.ts` add `import { keepMine } from "@/lib/offline/keep-mine";` and, in the returned object, `keepMine: run(keepMine),`.

- [ ] **Step 5: The button** — `src/components/sync/keep-mine-button.tsx`

```tsx
"use client";

import { useState } from "react";
import { Loader2, PenLine } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useMoneyWrites } from "@/hooks/use-money-writes";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/use-translation";
import type { KeepMine } from "@/lib/sync-issue-text";

/** Re-sends the owner's own value after a clash, then lets the list mark the item checked. */
export function KeepMineButton({ keep, onDone }: { keep: KeepMine; onDone: () => void }) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const writes = useMoneyWrites();
  const [busy, setBusy] = useState(false);

  const click = async () => {
    setBusy(true);
    const res = await writes.keepMine(keep);
    setBusy(false);
    if ("error" in res && res.error) {
      toast({ variant: "destructive", title: t("sync.review.failed"), description: res.error });
      return;
    }
    toast({ title: t("sync.review.mineKept") });
    onDone();
  };

  return (
    <Button size="sm" variant="secondary" disabled={busy} onClick={click}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PenLine className="h-4 w-4" aria-hidden />}
      {t("sync.review.keepMine")}
    </Button>
  );
}
```

- [ ] **Step 6: The list** — `src/components/sync/review-list.tsx` (Stage 1B). Make these changes:

(a) Replace `import { issueText } from "@/lib/sync-issue-text";` with `import { formatLineVars, issueText } from "@/lib/sync-issue-text";` and add `import { KeepMineButton } from "@/components/sync/keep-mine-button";`.

(b) Delete `const MONEY_VARS = new Set(["charged", "catalog", "price", "debt", "balance", "limit"]);` (it now lives in `formatLineVars`).

(c) Replace the line item

```tsx
                    {t(line.key, Object.fromEntries(Object.entries(line.vars).map(([k, v]) => [k, MONEY_VARS.has(k) && typeof v === "number" ? formatCurrency(v) : v])))}
```
with
```tsx
                    {t(line.key, formatLineVars(line.vars, { money: formatCurrency, date: (iso) => new Date(iso).toLocaleDateString(i18n.language), t }))}
```

(d) In the card's button row (`<div className="flex flex-wrap gap-2">`) make three edits:

1. Directly **above** the existing `<Button size="sm" disabled={pending} onClick={() => check(item.id)}>` add
```tsx
                {text.keepMine && <KeepMineButton keep={text.keepMine} onDone={() => check(item.id)} />}
```
2. Inside that button replace `{t("sync.review.checked")}` with
```tsx
                  {t(text.keepMine ? "sync.review.keepTheirs" : "sync.review.checked")}
```
3. Directly **after** the existing `{text.saleId && ( … )}` block (the "Open the sale" button, left as Stage 1B wrote it) add
```tsx
                {text.href && (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={text.href}>
                      <ExternalLink className="h-4 w-4" aria-hidden />
                      {t("sync.review.open")}
                    </Link>
                  </Button>
                )}
```

- [ ] **Step 7: Texts** — add to each `src/locales/{en,fr,ar}/sync.json` (before the final `}`, mind the comma).

`en`:
```json
    "sync.review.kind.edit_conflict": "Changed on another till too",
    "sync.review.kind.delete_skipped": "Not deleted",
    "sync.review.kind.balance_negative": "Customer now in credit",
    "sync.review.kind.writeoff_clamped": "Write-off reduced",
    "sync.review.kind.writeoff_not_needed": "Nothing to write off",
    "sync.review.kind.customer_merged": "Customer already existed",
    "sync.review.kind.customer_same_phone": "Two customers share a phone",
    "sync.review.kind.category_merged": "Category already existed",
    "sync.review.kind.op_rejected": "Not saved",
    "sync.review.line.edit": "{{label}} — {{field}}: this till changed it to “{{mine}}”, but it had already been changed to “{{theirs}}”. “{{theirs}}” was kept.",
    "sync.review.line.blocked.email_taken": "{{label}} — {{field}}: “{{mine}}” was not saved, another customer already uses it.",
    "sync.review.line.blocked.name_taken": "{{label}} — {{field}}: “{{mine}}” was not saved, another category has that name.",
    "sync.review.line.blocked.category_missing": "{{label}} — {{field}}: the category you chose no longer exists, so it was not changed.",
    "sync.review.line.delete.changed": "{{label}} was not deleted: it was changed after this till last saw it.",
    "sync.review.line.delete.has_balance": "{{label}} was not deleted: the customer owes money.",
    "sync.review.line.delete.has_history": "{{label}} was not deleted: the customer has sales.",
    "sync.review.line.delete.in_use": "{{label}} was not deleted: it is still used.",
    "sync.review.line.negative": "{{name}}'s balance is now {{balance}}: they paid more than they owed.",
    "sync.review.line.clamped": "{{name}}: you wrote off {{asked}}, but only {{applied}} was still owed. {{applied}} was written off.",
    "sync.review.line.not_needed": "{{name}} no longer owed anything, so nothing was written off.",
    "sync.review.line.merged": "{{name}} already existed (same email, or same phone and name). The new entry was joined to it.",
    "sync.review.line.same_phone": "{{name}} has the same phone as {{other}}. They were kept as two customers.",
    "sync.review.line.category_merged": "The category “{{name}}” already existed. The new one was joined to it.",
    "sync.review.line.rejected": "{{what}} was not saved: {{reason}}.",
    "sync.review.line.rejected_amount": "{{what}} ({{amount}}) was not saved: {{reason}}.",
    "sync.review.op.payment": "A customer payment",
    "sync.review.op.writeoff": "A debt write-off",
    "sync.review.op.void": "A payment cancellation",
    "sync.review.op.customer": "A customer change",
    "sync.review.op.expense": "An expense",
    "sync.review.op.income": "An income entry",
    "sync.review.op.category": "A category change",
    "sync.review.op.other": "A change",
    "sync.review.reason.customer_not_found": "the customer no longer exists",
    "sync.review.reason.not_found": "the record no longer exists",
    "sync.review.reason.category_not_found": "the category no longer exists",
    "sync.review.reason.pos_role_denied": "this staff member may not do it",
    "sync.review.reason.other": "it could not be recorded",
    "sync.review.field.name": "name",
    "sync.review.field.phone": "phone",
    "sync.review.field.email": "email",
    "sync.review.field.address": "address",
    "sync.review.field.credit_limit": "credit limit",
    "sync.review.field.description": "description",
    "sync.review.field.details": "details",
    "sync.review.field.amount": "amount",
    "sync.review.field.expense_date": "date",
    "sync.review.field.entry_date": "date",
    "sync.review.field.category_id": "category",
    "sync.review.field.person_name": "person",
    "sync.review.empty_value": "(empty)",
    "sync.review.keepMine": "Keep mine",
    "sync.review.keepTheirs": "Keep theirs",
    "sync.review.open": "Open",
    "sync.review.mineKept": "Your value was saved and will be sent."
```
`fr`:
```json
    "sync.review.kind.edit_conflict": "Modifié aussi sur une autre caisse",
    "sync.review.kind.delete_skipped": "Non supprimé",
    "sync.review.kind.balance_negative": "Client maintenant créditeur",
    "sync.review.kind.writeoff_clamped": "Annulation de dette réduite",
    "sync.review.kind.writeoff_not_needed": "Rien à annuler",
    "sync.review.kind.customer_merged": "Ce client existait déjà",
    "sync.review.kind.customer_same_phone": "Deux clients ont le même téléphone",
    "sync.review.kind.category_merged": "Cette catégorie existait déjà",
    "sync.review.kind.op_rejected": "Non enregistré",
    "sync.review.line.edit": "{{label}} — {{field}} : cette caisse l'a changé en « {{mine}} », mais il avait déjà été changé en « {{theirs}} ». « {{theirs}} » a été conservé.",
    "sync.review.line.blocked.email_taken": "{{label}} — {{field}} : « {{mine}} » n'a pas été enregistré, un autre client l'utilise déjà.",
    "sync.review.line.blocked.name_taken": "{{label}} — {{field}} : « {{mine}} » n'a pas été enregistré, une autre catégorie porte ce nom.",
    "sync.review.line.blocked.category_missing": "{{label}} — {{field}} : la catégorie choisie n'existe plus, rien n'a été changé.",
    "sync.review.line.delete.changed": "{{label}} n'a pas été supprimé : il a été modifié après la dernière synchronisation de cette caisse.",
    "sync.review.line.delete.has_balance": "{{label}} n'a pas été supprimé : le client a un solde à payer.",
    "sync.review.line.delete.has_history": "{{label}} n'a pas été supprimé : le client a des ventes.",
    "sync.review.line.delete.in_use": "{{label}} n'a pas été supprimé : il est encore utilisé.",
    "sync.review.line.negative": "Le solde de {{name}} est maintenant de {{balance}} : il a payé plus que sa dette.",
    "sync.review.line.clamped": "{{name}} : vous avez annulé {{asked}}, mais il ne restait que {{applied}} à payer. {{applied}} a été annulé.",
    "sync.review.line.not_needed": "{{name}} ne devait plus rien : rien n'a été annulé.",
    "sync.review.line.merged": "{{name}} existait déjà (même e-mail, ou même téléphone et même nom). La nouvelle fiche a été rattachée à l'existante.",
    "sync.review.line.same_phone": "{{name}} a le même téléphone que {{other}}. Ils sont restés deux clients.",
    "sync.review.line.category_merged": "La catégorie « {{name}} » existait déjà. La nouvelle y a été rattachée.",
    "sync.review.line.rejected": "{{what}} n'a pas été enregistré : {{reason}}.",
    "sync.review.line.rejected_amount": "{{what}} ({{amount}}) n'a pas été enregistré : {{reason}}.",
    "sync.review.op.payment": "Un paiement de client",
    "sync.review.op.writeoff": "Une annulation de dette",
    "sync.review.op.void": "L'annulation d'un paiement",
    "sync.review.op.customer": "Une modification de client",
    "sync.review.op.expense": "Une dépense",
    "sync.review.op.income": "Une entrée d'argent",
    "sync.review.op.category": "Une modification de catégorie",
    "sync.review.op.other": "Une modification",
    "sync.review.reason.customer_not_found": "le client n'existe plus",
    "sync.review.reason.not_found": "l'enregistrement n'existe plus",
    "sync.review.reason.category_not_found": "la catégorie n'existe plus",
    "sync.review.reason.pos_role_denied": "cet employé n'en a pas le droit",
    "sync.review.reason.other": "il n'a pas pu être enregistré",
    "sync.review.field.name": "nom",
    "sync.review.field.phone": "téléphone",
    "sync.review.field.email": "e-mail",
    "sync.review.field.address": "adresse",
    "sync.review.field.credit_limit": "limite de crédit",
    "sync.review.field.description": "description",
    "sync.review.field.details": "détails",
    "sync.review.field.amount": "montant",
    "sync.review.field.expense_date": "date",
    "sync.review.field.entry_date": "date",
    "sync.review.field.category_id": "catégorie",
    "sync.review.field.person_name": "personne",
    "sync.review.empty_value": "(vide)",
    "sync.review.keepMine": "Garder le mien",
    "sync.review.keepTheirs": "Garder l'autre",
    "sync.review.open": "Ouvrir",
    "sync.review.mineKept": "Votre valeur a été enregistrée et sera envoyée."
```
`ar`:
```json
    "sync.review.kind.edit_conflict": "تم تعديله أيضاً على صندوق آخر",
    "sync.review.kind.delete_skipped": "لم يُحذف",
    "sync.review.kind.balance_negative": "رصيد الزبون أصبح لصالحه",
    "sync.review.kind.writeoff_clamped": "تم تخفيض الشطب",
    "sync.review.kind.writeoff_not_needed": "لا يوجد ما يُشطب",
    "sync.review.kind.customer_merged": "الزبون موجود مسبقاً",
    "sync.review.kind.customer_same_phone": "زبونان لهما نفس الهاتف",
    "sync.review.kind.category_merged": "الصنف موجود مسبقاً",
    "sync.review.kind.op_rejected": "لم يُحفظ",
    "sync.review.line.edit": "{{label}} — {{field}}: غيّره هذا الصندوق إلى «{{mine}}» لكنه كان قد تغيّر إلى «{{theirs}}». تم الإبقاء على «{{theirs}}».",
    "sync.review.line.blocked.email_taken": "{{label}} — {{field}}: لم يُحفظ «{{mine}}» لأن زبوناً آخر يستعمله.",
    "sync.review.line.blocked.name_taken": "{{label}} — {{field}}: لم يُحفظ «{{mine}}» لأن صنفاً آخر يحمل هذا الاسم.",
    "sync.review.line.blocked.category_missing": "{{label}} — {{field}}: الصنف الذي اخترته لم يعد موجوداً فلم يتم التغيير.",
    "sync.review.line.delete.changed": "{{label}} لم يُحذف: تم تعديله بعد آخر مرة رآه فيها هذا الصندوق.",
    "sync.review.line.delete.has_balance": "{{label}} لم يُحذف: على الزبون دين.",
    "sync.review.line.delete.has_history": "{{label}} لم يُحذف: للزبون مبيعات.",
    "sync.review.line.delete.in_use": "{{label}} لم يُحذف: ما زال مستعملاً.",
    "sync.review.line.negative": "رصيد {{name}} أصبح {{balance}}: دفع أكثر مما كان عليه.",
    "sync.review.line.clamped": "{{name}}: شطبت {{asked}} لكن المتبقي كان {{applied}} فقط. تم شطب {{applied}}.",
    "sync.review.line.not_needed": "لم يعد {{name}} مديناً بشيء فلم يُشطب شيء.",
    "sync.review.line.merged": "{{name}} موجود مسبقاً (نفس البريد، أو نفس الهاتف والاسم). تم ربط السجل الجديد به.",
    "sync.review.line.same_phone": "{{name}} له نفس هاتف {{other}}. بقيا زبونين منفصلين.",
    "sync.review.line.category_merged": "الصنف «{{name}}» موجود مسبقاً. تم ربط الجديد به.",
    "sync.review.line.rejected": "{{what}} لم يُحفظ: {{reason}}.",
    "sync.review.line.rejected_amount": "{{what}} ({{amount}}) لم يُحفظ: {{reason}}.",
    "sync.review.op.payment": "دفعة من زبون",
    "sync.review.op.writeoff": "شطب دين",
    "sync.review.op.void": "إلغاء دفعة",
    "sync.review.op.customer": "تعديل على زبون",
    "sync.review.op.expense": "مصروف",
    "sync.review.op.income": "إيراد",
    "sync.review.op.category": "تعديل على صنف",
    "sync.review.op.other": "تعديل",
    "sync.review.reason.customer_not_found": "الزبون لم يعد موجوداً",
    "sync.review.reason.not_found": "السجل لم يعد موجوداً",
    "sync.review.reason.category_not_found": "الصنف لم يعد موجوداً",
    "sync.review.reason.pos_role_denied": "هذا الموظف غير مخول بذلك",
    "sync.review.reason.other": "تعذر تسجيله",
    "sync.review.field.name": "الاسم",
    "sync.review.field.phone": "الهاتف",
    "sync.review.field.email": "البريد الإلكتروني",
    "sync.review.field.address": "العنوان",
    "sync.review.field.credit_limit": "حد الدين",
    "sync.review.field.description": "الوصف",
    "sync.review.field.details": "التفاصيل",
    "sync.review.field.amount": "المبلغ",
    "sync.review.field.expense_date": "التاريخ",
    "sync.review.field.entry_date": "التاريخ",
    "sync.review.field.category_id": "الصنف",
    "sync.review.field.person_name": "الشخص",
    "sync.review.empty_value": "(فارغ)",
    "sync.review.keepMine": "الإبقاء على قيمتي",
    "sync.review.keepTheirs": "الإبقاء على القيمة الأخرى",
    "sync.review.open": "فتح",
    "sync.review.mineKept": "تم حفظ قيمتك وسيتم إرسالها."
```

- [ ] **Step 8: Verify and commit**

```bash
npx vitest run src && npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(sync): review items for daily-money kinds, with Keep mine / Keep theirs

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: the new tests pass (6 in `sync-issue-text` + 1 `formatLineVars` + 3 in `keep-mine`).

---

## Task 16: Review, end-to-end check, spec and wiki

**Needs:** the migration applied and the server running (ask the user; do not do it yourself).

- [ ] **Step 1: One review pass** over `git diff <stage-1-head>...HEAD` in both worktrees, same brief as the Stage 0 and 1A reviews, plus these questions:
1. Can any of the 16 operations apply twice, or be lost? Walk each handler through "the handler ran, then the request died before `finish`": `customer.update` (the second run finds the server already holding the value: quiet), `customer.delete` (row gone: applied), payments and write-offs (id exists: duplicate), void (`already_voided`: applied), expense / income / category create (unique id: duplicate).
2. Does a customer created offline and merged end with every later operation on the surviving row? Follow `customer.create` → `customer.payment` → `sale.create` (credit) for one client id through `resolveAlias`, and the till side: the tombstone removes the client row, the pulled payment (same id, now with the real `customer_id`) replaces the local one.
3. Can the pull ever send a cost field, a device passcode or an IMEI? (`tillRepairRow`, `tillProductRow`.)
4. Does any converted screen still import a deleted server action? (`grep -rn "app/\(customers\|debts\|expenses\|income\)/actions" src` is empty.)
5. Does `buildStatement` (POS) equal `buildStatement` (server) on the shared vectors, and does the debts overview equal `GET /pos/customers/debts` on a real store (compare the totals on one store with both open)?
6. The role gates: every handler calls `gate(...)` first; the till hides the buttons AND its write functions check the role; the server checks again from the operation's own `staff_id`.
7. The live routes in `crud.ts` after Task 3: identical status codes and bodies for create, patch, delete.

Fix what it finds; re-run all tests in both worktrees.

- [ ] **Step 2: Checklist** (production build, Chrome, signed in as the owner; "offline" = stop both local servers, as in Stage 0; the SQL lines are run by the user)

| # | Do | See |
|---|---|---|
| 1 | After the first sync open `/customers`, `/debts`, `/expenses`, `/income` | Same lists and totals as before this stage. Pill "Synced". |
| 2 | Online: add a customer, record a payment for another, add an expense | Each shows at once; `select count(*) from pos_sync_ops where kind in ('customer.create','customer.payment','expense.create')` rises by 3, once each. |
| 3 | Offline: reload `/customers`, `/debts`, `/expenses`, `/income` | Each opens from the cached shell with its data. |
| 4 | Offline: open `/customers/<id>` of a customer you never opened before (from the list: a hard navigation) | The right customer, not another one (id read from the URL). Same for `/customers/<id>/statement?from=…&to=…`. |
| 5 | Offline: create customer "Test A", record a payment of 50 on her, then sell her something on credit in `/pos` | All three work; pill "Offline · 3 waiting". Online: all applied; `pos_payments` has the payment under the client id; the sale is on her. |
| 6 | Offline: create a customer with the same phone and the same name (other case) as an existing one | Online: no new row; her payment and sale sit on the existing customer; the local copy shows one customer; a "Customer already existed" item (information). |
| 7 | Offline: create a customer with the same phone but a different name | Two customers; a "Two customers share a phone" item. |
| 8 | Offline: pay more than a customer owes | After sync the balance is negative and a "Customer now in credit" item is listed. |
| 9 | Record a payment on another browser while this till is offline, then write off the full old balance offline | After sync: written off only what was left; "Write-off reduced" item. |
| 10 | Edit a customer's name offline and, meanwhile, rename the same customer on another browser | After sync the other browser's name stays; a "Changed on another till too" item shows both; **Keep mine** applies yours; **Keep theirs** just clears it. |
| 11 | Edit a customer's phone offline while the other browser changed only the address | Both changes are kept; no item. |
| 12 | Offline: delete a customer who owes money; delete one who owes nothing and has no sales | The first is refused with the message; the second disappears and is deleted after sync. Delete one that the other browser changed → "Not deleted" item. |
| 13 | Offline: void a payment, then add an expense, edit it, delete it, add and rename a category, delete a category in use | Each works as described; the in-use delete is refused on the till. |
| 14 | Offline: open `/debts`; open the reminder menu | Aged totals and suppliers' balances shown ("as of the last sync"); the WhatsApp / SMS entries are disabled with "needs internet"; "Print statement" works. |
| 15 | Offline: open a statement, Print; try "PDF" | Print dialog opens. PDF: note whether it works (it loads two lazy chunks); if it fails offline, leave it and report. |
| 16 | Sign in as a cashier (staff PIN) | `/expenses` and `/income` stay closed (middleware); write-off and void buttons are absent; payments work and are attributed to the cashier. |
| 17 | Arabic | All new texts in Arabic; the statement and debts tables read right-to-left; the review items read well. |
| 18 | Update the app version while offline data is waiting (rebuild + restart) | The queue is intact; after reload the six pages still open offline. |
| 19 | Sign out | `page-shells` cache is emptied (DevTools → Application → Cache storage). |

- [ ] **Step 3: Spec** — in `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md`:
  - §5, row "New customer, supplier, product, category": replace "A duplicate (same phone, same barcode, same name) is merged into the existing row and later operations are pointed at it; reported as info." with "A duplicate is merged into the existing row (customer: same email, or same phone and same name; category: same name; product: same barcode; supplier: same name) and later operations are pointed at it through an alias; reported as info. A customer with the same phone but another name is created and reported."
  - §5, row "Customer debt payment, supplier payment": append "A write-off is clamped to what is still owed (and reported)."
  - §4.2: add `customerSales` (credit sales of any age, other customer sales 90 days), `customerRepairs`, `debtSuppliers` to the table list.
  - §11, Stage 2 row: "Customers (create, edit, delete, debt payments, write-off, void, statement), expenses, income and their categories, the debts page."

- [ ] **Step 4: Wiki** — update `entities/blink-pos.md` (what Stage 2 added: the four client-id functions, `pos_sync_aliases`, the 16 operations, the eight pull tables, the six thin pages, `edit_conflict` / "Keep mine", the 16 decisions above), `concepts/` where the offline design is described, and append to `log.md`.

---

## Self-review (done while writing)

- **Spec coverage (stage 2 row + §5 rules):** customers list/detail/create/edit/delete → Tasks 3, 8, 11; debt payment, write-off, void, statement → Tasks 1, 3, 7, 8, 11; debts page → Tasks 5, 7, 12; expenses and income with categories → Tasks 4, 9, 13; payments and expenses are facts, balance below zero flagged → Tasks 1–3 (`balance_negative`); new customers with client ids, duplicate merged and reported as info → Tasks 1, 3 (alias, tombstone, `customer_merged`); edits field by field, server wins, review item with both values → Tasks 2–4, 15; deletes only if unchanged, else skipped and listed → Tasks 2–4; detail ids from `usePathname()` → Tasks 7, 11; only thin pages in the shell cache → Tasks 11–14; online-only parts show "needs internet" → Task 11 (reminders); every write through the queue, online or offline → Tasks 8–13; live SQL functions untouched, new variants with a migration and scratch-database scenarios → Task 1.
- **Names checked:** payload keys are the same on both sides: `customer.create {customer_id, name, phone, email, address, credit_limit}`, `customer.update {customer_id, changes, base}`, `customer.delete {customer_id, base}`, `customer.payment {payment_id, customer_id, amount, notes}`, `customer.writeoff {payment_id, customer_id, amount, reason}`, `customer.payment.void {payment_id, reason}`, `customer.remind {customer_id}`, `expense.* {expense_id, description, amount, expense_date, category_id, person_name}`, `income.* {income_id, details, amount, entry_date, category_id, person_name}`, `finance_category.* {type, category_id, name | changes, base}`. SQL parameter names match the `rpc` calls. Pull rows (`customerPayments`, `customerSales`, `customerRepairs`, `expenses`, `expenseCategories`, `income` with `category_id`, `incomeCategories`, `debtSuppliers`) match the `Local*` types and the Dexie table names. Issue `details` produced in `pos-sync-money.ts` (`entity`, `id`, `label`, `fields[{field, mine, theirs, base, reason?, mine_label?, theirs_label?}]`, `reason`, `name`, `customer_id`, `asked`, `applied`, `balance`, `other_name`, `op_kind`, `amount`) are what `issueText` reads. `enqueue(db, { kind, payload, apply, staffId }, now)` is the Stage 1A signature.
- **Known limits, stated:**
  - A customer's page shows **sales of the last 90 days plus every credit sale**; older cash sales and line items of older credit sales are not on the till.
  - The check and the write of an edit are two statements (decision 5).
  - A payment or write-off for a customer deleted before the till synced is **rejected** and listed with its amount, not recorded; the owner re-enters it.
  - Two customers with the same phone and different names stay two customers (decision 4); a typing variation of a name offline is a duplicate the owner merges by hand.
  - Finance rows reach every role's session (decision 10); expenses and income are not secret from someone with the PC.
  - `pullChanges` reads tombstones with `.limit(5000)`, but PostgREST caps at `max_rows` (1000 by default): a till offline through more than 1000 deletions of tracked rows would miss some. Pre-existing from Stage 1A; worth a follow-up (page the tombstones).
  - A deleted staff member's operations are treated as the owner's (`staffResolver`); for role-gated operations that is a gap (decision 16).
  - Online overpayments are now flagged for review (decision 7), which is new behaviour.
  - `debtSuppliers` is a stopgap until Stage 3; supplier payments stay online-only.
  - Opening a repair from a customer page, the search palette, and PDF download of a statement (lazy chunks) are not guaranteed offline.
  - The converted forms keep react-hook-form + zod rather than moving to yup (decision 15).
