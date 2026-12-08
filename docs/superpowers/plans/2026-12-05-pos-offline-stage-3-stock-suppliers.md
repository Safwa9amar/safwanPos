# Blink POS Offline — Stage 3 (Stock and Suppliers) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Products, categories, stock adjustments, stock history, suppliers, supplier payments, direct purchases and purchase orders (create, receive, "received now") open and work with no internet. Screens read the local database and every write is a queued operation; the server applies each operation once, through the same business code as its online endpoint, and flags what a person should look at.

**Architecture:** Stage 1 gave the till a local copy (`products`, `customers`, `packs`, `sales`), an outbox, a paged pull and a `PULL_TABLES` registry. This stage adds (a) the rest of a product's non-secret fields to the local `products`, (b) local tables for categories, suppliers, payments, purchase orders and direct purchases, (c) a separate, owner/manager-only set of **cost tables** (`product_costs`, `stock_batches`, `stock_movements`) that is cleared from the PC when a cashier or repair member is acting, (d) a **depends-on** mechanism (`needs`) so an operation whose prerequisite was refused is refused with it and listed with it, (e) **id aliases** for rows merged into an existing duplicate, and (f) server wrapper functions that give stock arrivals the time they happened and the client's ids. Existing pages become thin pages reading the local copy; their components keep their props and change only where they read or write.

**Tech Stack:** as Stage 1A (Next.js 15, Serwist 9, Dexie 4 + `dexie-react-hooks`, Vitest + fake-indexeddb, react-hook-form + zod; Hono + zod-openapi, Supabase, `node:test`, plpgsql).

**Spec:** `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md` §4, §5, §10, §11 · **Spike rules:** `docs/superpowers/specs/2026-12-05-pos-offline-spike-results.md` · **Earlier plans:** Stage 0 foundations, 1A (till sales), 1B (review list), 1C (offline PIN) in this folder.

**Two parts, each shippable alone.**
- **Part 3A — Products and stock** (Tasks A1–A14): server wrappers and handlers for product, category and stock operations; depends-on and alias mechanisms; cost tables; local tables; `/inventory`, `/inventory/categories`, product sheet, stock tab, packs read-only; review-list actions for edit conflicts.
- **Part 3B — Suppliers and purchases** (Tasks B1–B12): server wrappers and handlers for suppliers, payments, purchase orders and direct purchases; local tables; `/suppliers`, `/suppliers/[id]`, `/suppliers/new-purchase-order`, `/purchases`. **Needs 3A merged** (it reuses the depends-on, alias, cost-table and online-only pieces); 3A needs nothing from 3B.

---

## Decisions this plan makes (confirm before executing)

1. **Costs live in a separate, restricted set of tables.** The till's shared `products` copy still has no cost field (1A). Owner/manager screens need buy prices, margins, batches and the stock history, so three more local tables hold them: `product_costs` (last cost, average cost, value at cost, unknown-cost units, next expiry), `stock_batches` and `stock_movements`. They are **not** part of the normal pull: the server sends them only when asked by name (`pull?table=product_costs&after=…`) and only to the owner or a manager; the engine asks only while the acting role is owner/manager; and `clearCosts()` empties them from the PC as soon as a cashier or repair member acts (online unlock or the 1C offline unlock). The UI keeps hiding cost for those roles as today. Honest limit (spec §12): while an owner/manager is acting, the data is readable on disk by anyone with the Windows account.
2. **Supplier, purchase-order and direct-purchase data goes to every role,** because the online endpoints already do (`gate()` = manager, cashier, repair; the supplier detail returns every order line's `cost_price` and the supplier balance). Making them owner/manager-only is a product change, not an offline one; it is a one-line change later (`restricted: "cost"` on those pull tables) and is listed in the report for the owner to decide. Offline, a cashier's purchase screen starts a line's cost from the last cost on the local order history and otherwise at 0 (the online screen reads `cost_price` from the server).
3. **Same primary key for new rows, plus an alias table for merges.** A product or supplier created on the till keeps its client UUID as its real primary key. If it duplicates an existing row (same barcode / same name) the server writes `pos_id_aliases(client_id → server_id)`, answers with an info issue, later operations resolve ids through the alias, and the till re-keys its local row when the alias arrives in the pull. For rows inserted by SQL functions (purchase orders, direct purchases, supplier payments) the id is supplied by a small `BEFORE INSERT` trigger that is inert unless a transaction-local setting is present, so **the live SQL functions are called unchanged**.
4. **One deliberate, additive edit of live TypeScript:** `ProductInput` in `src/routes/pos/catalog/product-ops.ts` gains an optional `id` that `createProduct` passes to its insert (the online routes never set it), and `toColumns` in `routes/pos/suppliers/crud.ts` plus three helpers in `routes/pos/catalog/categories.ts` gain the `export` keyword. Everything else on the online path is untouched.
5. **"Dated when it happened" by wrapper, not by changing the trigger.** `pos_stock_track` always dates a new batch and movement `clock_timestamp()`. The new SQL wrappers call the live functions, then move `received_at` / `created_at` of exactly the rows made in that transaction (`created_at >= now()`, and `now()` is the transaction start) back to the corrected `occurred_at`. First-expiry-first-out order uses expiry first, so only batches without an expiry date can shift position. Documented in the migration header.
6. **Every wrapper is atomic and repeat-safe through `pos_op_once(store, op_id)`.** The mark and the effect commit in one transaction, so the "handler may run twice after a crash" rule of Stage 0 holds even for stock and balances.
7. **Edits are field by field with the till's old value.** An edit operation carries `base` (what the till believed each changed field was) and `changes`. The server applies a field when the server value still equals `base` (or already equals the new value) and otherwise keeps the server value and files an `edit_conflict` issue with both values. The edits go through the **existing** `updateProduct` / the supplier column update, so the online price keeps Blink's price review (a different online price becomes a suggestion; within ±20 % of Blink's reference it is auto-accepted, as online today — the spec's "never a direct change" is exactly this flow). "Keep mine" re-applies the offline values by a new owner/manager endpoint.
8. **"Not changed since" is judged on the editable fields, not on `updated_at`.** `store_products.updated_at` moves on every sale, so a delete guarded by it would almost never apply. Delete and edit compare the fields the screen can edit (never stock, never balance).
9. **Depends-on (`needs`).** The outbox row gets `needs: opId[]`, computed at enqueue time from a registry (`OP_LINKS`: which ids an operation creates and which it references). The wire operation carries `needs`; before running an operation the server looks up its `needs` in `pos_sync_ops` and, if any was rejected, records the operation as rejected with code `depends_on_rejected`, the same `group` as the root, and an issue per operation. The review list groups issues by `group`. The till reverts the local effect of every rejected operation from an `undo` plan stored with the outbox row.
10. **Stock counts stay online-only.** No screen sets stock to an absolute number today (the adjust dialog is already "in/out by quantity"), and the new `stock.adjust` payload is `strict()` with no absolute field, so an absolute stock cannot be queued. `setBatchCost` (batch ids exist only on the server), CSV/JSON import and export, photo upload and URL image import, Blink Library, invoice scan, price history/pricing review and product discovery stay online-only and show the needs-internet state offline. Supplier **credits** (debt adjustments) are out of this stage's scope list and stay online-only (a clear next step: same pattern as payments).
11. **Packs are read-only offline.** `/packs` becomes a hybrid page: online it is the page it is today; offline it shows the sellable packs from the local copy.
12. **Local windows.** Stock movements: the last 30 days (`POS_SYNC_MOVEMENT_DAYS`); batches: open batches plus the last 30 days; suppliers, payments, orders and direct purchases: everything.
13. **Local database versions.** 3A is Dexie version 4, 3B version 5 (Stage 2 takes 3; if the numbers differ when you start, use the next free ones — nothing depends on the numbers). Version 4 clears the pull cursor in its `upgrade`, so every table is refilled by one full pull after the update (the older `products` rows lack the new fields).
14. **One piece of cross-stage shared code is created here and must be reused, not duplicated, by Stage 2:** `src/lib/offline/op-links.ts` (+ `needs` in the outbox and wire), `src/components/sync/online-only.tsx`, `src/lib/offline/thin-pages.ts` (shared list for the service worker and the warm-up). If Stage 2 landed first and already has one of them, extend it instead of creating it (each task says so where it applies).

## Scope

In: the two parts above. Out (later or never): supplier credits; purchase-order editing (there is no screen for it); cancelling a purchase order; bulk import/export; anything in spec §10.

## Ground rules

Same as Stage 1A: work only in the worktrees `~/safwanPos-wt/pos-offline` (**POS**) and `~/blink-server-wt/pos-offline` (**SERVER**), branch `feat/pos-offline`; never push, deploy or run DDL on the cloud database (the user applies migrations; SQL is tested on the scratch database, `scripts/scratch-db.sh`, from 1A Task 1); every UI text in `en`, `fr`, `ar`; no physical Tailwind classes (`ms-`/`me-`/`ps-`/`pe-`, `text-start`); commit after each task with the trailer `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Server tests need dummy env vars inline (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `POS_JWT_SECRET` ≥ 32 chars). A detail page that must open offline reads its id with `usePathname()` through `useRouteId()`, **never `useParams()`** (spike rule 1). Anything that must survive a hard navigation offline lives in the local database or `localStorage`, not only in React state (spike rule 4).

**Reading note.** Stage 1A/1B/1C are being implemented while this plan is written. Wherever a task edits a file those stages own, the task quotes the code **as the 1A/1B plans define it** and says what to check; if the implemented file differs, keep the contract (names, shapes) and adapt the edit.

---

# PART 3A — PRODUCTS AND STOCK

## File map (3A)

**SERVER**
| File | Responsibility |
|---|---|
| `supabase/migrations/20261208120000_pos_offline_stock.sql` | `pos_id_aliases`, `pos_op_done`, `pos_op_once`, `updated_at` on batches/movements, `pos_stock_adjust_offline` |
| `scripts/sql/pos-offline-stock-scenarios.sql` | SQL scenarios |
| `src/db/schema/pos.ts` | Drizzle mirror |
| `src/lib/pos-sync.ts` (+ test) | `needs`, `dependencyOutcome`, `statusOf` dependency |
| `src/lib/pos-sync-store.ts` | `statusOf`, `aliasResolver` |
| `src/lib/pos-sync-merge.ts` (+ test) | Field-by-field compare (shared with 3B) |
| `src/lib/pos-sync-catalog.ts` (+ test) | Payloads, `fieldValues`, outcomes for product / category / stock operations |
| `src/lib/pos-sync-handlers.ts` | `product.create`, `product.update`, `product.delete`, `category.save`, `category.delete`, `stock.adjust` |
| `src/routes/pos/catalog/product-ops.ts`, `categories.ts` | Additive edits (decision 4) |
| `src/lib/pos-sync-pull.ts` (+ test) | Richer products, `categories`, `id_aliases`, restricted cost tables |
| `src/lib/pos-sync-conflicts.ts`, `src/routes/pos/sync/index.ts`, `src/validators/pos-sync.ts` | "Keep mine" endpoint, `needs` in the wire |

**POS**
| File | Responsibility |
|---|---|
| `src/lib/offline/types.ts`, `db.ts` | Local tables v4 |
| `src/lib/offline/op-links.ts` (+ test) | Which ids an operation creates / references / moves |
| `src/lib/offline/op-revert.ts` (+ test) | Undo plans |
| `src/lib/offline/outbox.ts`, `engine.ts`, `transport.ts` (+ tests) | `needs`, `undo`, revert on refusal, cost step, alias apply, held rows |
| `src/lib/offline/costs.ts` (+ test) | `clearCosts`, `COST_TABLES` |
| `src/lib/offline/inventory-data.ts` (+ test) | Local rows → the view models the inventory screens use; local stock detail |
| `src/lib/offline/catalog-ops.ts` (+ test) | Local writers for product / category / stock operations |
| `src/hooks/use-inventory-data.ts`, `src/hooks/use-catalog-ops.ts`, `src/hooks/use-route-id.ts` | Hooks |
| `src/components/sync/online-only.tsx` | Needs-internet state for one control |
| `src/app/inventory/page.tsx`, `categories/page.tsx`, `src/components/inventory/inventory-page-data.tsx`, `categories-page-data.tsx` | Thin pages |
| `src/components/inventory/{inventory-page-client,product-form,adjust-stock-dialog,product-stock-tab,product-sheet,categories-page-client,import-dialog,product-image-picker,product-pricing-panel}.tsx` | Read local, write through the queue, online-only parts |
| `src/app/packs/page.tsx`, `src/components/packs/packs-page-data.tsx`, `packs-read-only.tsx` | Packs hybrid page |
| `src/lib/offline/thin-pages.ts`, `warm-shells.ts`, `src/app/sw.ts`, `src/context/sync-context.tsx` | Cache the shells |
| `src/lib/sync-issue-text.ts`, `src/components/sync/review-list.tsx`, `src/app/settings/sync/review/actions.ts` | Edit conflicts, grouped refusals, "keep mine" |
| `src/locales/{en,fr,ar}/{inventory,sync,packs}.json` | Texts |

---

## Task A1: Migration — aliases, once-marks, dated stock adjustment (SERVER, scenarios first)

**Files:**
- Create: `supabase/migrations/20261208120000_pos_offline_stock.sql`, `scripts/sql/pos-offline-stock-scenarios.sql`
- Modify: `src/db/schema/pos.ts`

- [ ] **Step 1: Write the scenarios first** — `scripts/sql/pos-offline-stock-scenarios.sql`. One transaction, rolled back.

```sql
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users (id) VALUES ('a0000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO users (id) VALUES ('a0000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO stores (id, owner_id, name) VALUES ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Scenario shop');
INSERT INTO store_products (id, store_id, title, price, pos_price, stock, sale_unit) VALUES
  ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Milk', 120, 110, 10, 'each');

CREATE TEMP TABLE r (name text, v jsonb);
CREATE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'SCENARIO FAILED: %', label; END IF; RAISE NOTICE 'ok: %', label; END $$;
CREATE FUNCTION pg_temp.adjust(p_op uuid, p_delta numeric, p_ctx jsonb DEFAULT '{}', p_hours numeric DEFAULT 5, p_product uuid DEFAULT 'c0000000-0000-0000-0000-000000000001')
RETURNS jsonb LANGUAGE sql AS $$
  SELECT pos_stock_adjust_offline('b0000000-0000-0000-0000-000000000001', p_op, p_product, p_delta, p_ctx,
                                  now() - make_interval(secs => p_hours * 3600))
$$;

-- 1. Arrival of 3 at 80 each, 5 hours ago: stock 10 -> 13, a batch and a movement dated then.
INSERT INTO r SELECT 's1', pg_temp.adjust('e1000000-0000-0000-0000-000000000001', 3,
  '{"reason":"adjustment_in","sub_reason":"found","source":"adjustment","unit_cost":"80","staff":null}');
SELECT pg_temp.ok('s1 stock 10 -> 13', (SELECT stock = 13 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s1 batch dated 5 h ago at cost 80', (SELECT received_qty = 3 AND unit_cost = 80 AND received_at < now() - interval '4 hours 59 minutes'
  FROM pos_stock_batches WHERE product_id = 'c0000000-0000-0000-0000-000000000001' AND source = 'adjustment'));
SELECT pg_temp.ok('s1 movement dated 5 h ago', (SELECT reason = 'adjustment_in' AND created_at < now() - interval '4 hours 59 minutes'
  FROM pos_stock_movements WHERE id = (SELECT (v->>'id')::uuid FROM r WHERE name = 's1')));
SELECT pg_temp.ok('s1 the opening batch keeps its own date', (SELECT received_at > now() - interval '1 minute'
  FROM pos_stock_batches WHERE product_id = 'c0000000-0000-0000-0000-000000000001' AND source = 'opening'));

-- 2. The same operation again: answered as a duplicate, nothing moves.
INSERT INTO r SELECT 's2', pg_temp.adjust('e1000000-0000-0000-0000-000000000001', 3,
  '{"reason":"adjustment_in","sub_reason":"found","source":"adjustment","unit_cost":"80"}');
SELECT pg_temp.ok('s2 duplicate', (SELECT (v->>'duplicate')::boolean FROM r WHERE name = 's2'));
SELECT pg_temp.ok('s2 stock still 13, one adjustment batch', (SELECT stock = 13 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000001')
  AND (SELECT count(*) = 1 FROM pos_stock_batches WHERE product_id = 'c0000000-0000-0000-0000-000000000001' AND source = 'adjustment'));

-- 3. A loss of 1: a difference, never an absolute value.
INSERT INTO r SELECT 's3', pg_temp.adjust('e1000000-0000-0000-0000-000000000002', -1,
  '{"reason":"adjustment_out","sub_reason":"damaged","note":"dropped"}');
SELECT pg_temp.ok('s3 stock 13 -> 12', (SELECT stock = 12 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s3 movement -1 with its note and an earlier date', (SELECT qty_change = -1 AND note = 'dropped' AND sub_reason = 'damaged' AND created_at < now() - interval '4 hours'
  FROM pos_stock_movements WHERE id = (SELECT (v->>'id')::uuid FROM r WHERE name = 's3')));

-- 4. Two tills each took 7 out of 12: the second goes past zero and is still recorded.
INSERT INTO r SELECT 's4a', pg_temp.adjust('e1000000-0000-0000-0000-000000000003', -7, '{"reason":"adjustment_out","sub_reason":"lost"}');
INSERT INTO r SELECT 's4b', pg_temp.adjust('e1000000-0000-0000-0000-000000000004', -7, '{"reason":"adjustment_out","sub_reason":"lost"}');
SELECT pg_temp.ok('s4 stock 12 -> -2', (SELECT stock = -2 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s4 the second movement owes 2', (SELECT uncosted_qty = 2 FROM pos_stock_movements WHERE id = (SELECT (v->>'id')::uuid FROM r WHERE name = 's4b')));

-- 5. A product deleted since: refused with a POS| code, the mark is rolled back with it.
DO $$ BEGIN
  PERFORM pos_stock_adjust_offline('b0000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000005',
    'c0000000-0000-0000-0000-00000000dead', 2, '{}'::jsonb, now());
  RAISE EXCEPTION 'SCENARIO FAILED: unknown product accepted';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE 'POS|product_not_found|%' THEN RAISE; END IF;
  RAISE NOTICE 'ok: s5 unknown product refused';
END $$;
SELECT pg_temp.ok('s5 no once-mark was left behind', NOT EXISTS (SELECT 1 FROM pos_op_done WHERE op_id = 'e1000000-0000-0000-0000-000000000005'));

-- 6. A zero change is refused.
DO $$ BEGIN
  PERFORM pos_stock_adjust_offline('b0000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000006',
    'c0000000-0000-0000-0000-000000000001', 0, '{}'::jsonb, now());
  RAISE EXCEPTION 'SCENARIO FAILED: zero accepted';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE 'POS|invalid_quantity|%' THEN RAISE; END IF;
  RAISE NOTICE 'ok: s6 zero change refused';
END $$;

-- 7. A time in the future is clamped to now (a till clock that is ahead cannot post-date a batch).
INSERT INTO r SELECT 's7', pg_temp.adjust('e1000000-0000-0000-0000-000000000007', 1, '{"reason":"adjustment_in","sub_reason":"found"}', -5);
SELECT pg_temp.ok('s7 never in the future', (SELECT created_at <= now() FROM pos_stock_movements WHERE id = (SELECT (v->>'id')::uuid FROM r WHERE name = 's7')));

-- 8. Batches and movements now carry updated_at, so a till can pull what changed.
UPDATE pos_stock_batches SET remaining_qty = remaining_qty WHERE product_id = 'c0000000-0000-0000-0000-000000000001' AND source = 'adjustment';
SELECT pg_temp.ok('s8 batch updated_at moves', (SELECT updated_at >= now() FROM pos_stock_batches WHERE product_id = 'c0000000-0000-0000-0000-000000000001' AND source = 'adjustment'));

ROLLBACK;
```
Expected: 15 `ok:` lines (4 + 2 + 2 + 2 + 2 + 1 + 1 + 1).

- [ ] **Step 2: Run, expect failure**

Run: `scripts/scratch-db.sh start && scripts/scratch-db.sh psql -f scripts/sql/pos-offline-stock-scenarios.sql`
Expected: `ERROR: function pos_stock_adjust_offline(...) does not exist`.

- [ ] **Step 3: The migration** — `supabase/migrations/20261208120000_pos_offline_stock.sql`

```sql
-- Blink POS — offline stock (stage 3A). Handlers: src/lib/pos-sync-handlers.ts
-- "product.*", "category.*", "stock.adjust".
--
-- NO live function is replaced here. This file adds:
--   pos_id_aliases   a till created a product/supplier that already existed (same barcode / same
--                    name): its client id points at the existing row; later operations resolve
--                    ids through it and the till re-keys its local row.
--   pos_op_done      an operation's effect and its mark commit in ONE transaction, so a repeat
--                    (Stage 0: "a handler may run twice after a crash") is a no-op.
--   updated_at       on pos_stock_batches / pos_stock_movements, so a till can pull what changed
--                    (a batch's remaining quantity changes without any product row changing).
--   pos_stock_adjust_offline  pos_stock_change + "it happened at p_at".
--
-- DATING. pos_stock_track (20261205170000) dates every new batch and movement clock_timestamp().
-- A stock arrival is a fact that happened when it happened (spec §5), so this wrapper calls the
-- live function and then moves received_at / created_at of exactly the rows made in this
-- transaction (created_at >= now(); now() is the transaction start) back to p_at. Batches are
-- consumed expiry first, then received_at, so only batches WITHOUT an expiry date can change
-- position because of this.

-- ─── Aliases ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pos_id_aliases (
  store_id   uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  client_id  uuid NOT NULL,
  server_id  uuid NOT NULL,
  entity     text NOT NULL CHECK (entity IN ('product', 'supplier')),
  op_id      uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, client_id)
);
CREATE INDEX IF NOT EXISTS idx_pos_id_aliases_since ON public.pos_id_aliases (store_id, created_at);
ALTER TABLE public.pos_id_aliases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_id_aliases FROM anon, authenticated;

-- ─── Once-marks ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pos_op_done (
  op_id      uuid PRIMARY KEY,
  store_id   uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pos_op_done ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_op_done FROM anon, authenticated;

-- TRUE the first time an operation reaches a wrapper, FALSE on a repeat. The caller returns
-- early on FALSE. The row is part of the caller's transaction: an error rolls the mark back.
CREATE OR REPLACE FUNCTION public.pos_op_once(p_store uuid, p_op uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE n int;
BEGIN
  INSERT INTO pos_op_done (op_id, store_id) VALUES (p_op, p_store) ON CONFLICT (op_id) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n = 1;
END $$;

-- ─── Delta pull of batches and movements ─────────────────────────────
ALTER TABLE public.pos_stock_batches   ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.pos_stock_movements ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_pos_stock_batches_updated   ON public.pos_stock_batches (store_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_updated ON public.pos_stock_movements (store_id, updated_at);
DROP TRIGGER IF EXISTS trg_pos_stock_batches_updated_at ON public.pos_stock_batches;
CREATE TRIGGER trg_pos_stock_batches_updated_at BEFORE UPDATE ON public.pos_stock_batches
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS trg_pos_stock_movements_updated_at ON public.pos_stock_movements;
CREATE TRIGGER trg_pos_stock_movements_updated_at BEFORE UPDATE ON public.pos_stock_movements
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ─── A stock change the till made, dated when it happened ────────────
-- p_ctx is the same jsonb POST /pos/catalog/products/{id}/stock/adjust gives pos_stock_change.
CREATE OR REPLACE FUNCTION public.pos_stock_adjust_offline(
  p_store uuid, p_op uuid, p_product uuid, p_delta numeric, p_ctx jsonb, p_at timestamptz
) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_mv jsonb;
  v_at timestamptz := least(coalesce(p_at, now()), now());
BEGIN
  IF NOT pos_op_once(p_store, p_op) THEN
    RETURN jsonb_build_object('duplicate', true);
  END IF;
  v_mv := pos_stock_change(p_store, p_product, p_delta, p_ctx);
  UPDATE pos_stock_movements SET created_at = least(created_at, v_at) WHERE id = (v_mv->>'id')::uuid;
  IF p_delta > 0 THEN
    UPDATE pos_stock_batches SET received_at = least(received_at, v_at), created_at = least(created_at, v_at)
     WHERE id IN (SELECT (e->>'batch_id')::uuid FROM jsonb_array_elements(v_mv->'batches') e)
       AND created_at >= now();
  END IF;
  RETURN v_mv || jsonb_build_object('duplicate', false);
END $$;

REVOKE EXECUTE ON FUNCTION public.pos_op_once(uuid, uuid),
  public.pos_stock_adjust_offline(uuid, uuid, uuid, numeric, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_op_once(uuid, uuid),
  public.pos_stock_adjust_offline(uuid, uuid, uuid, numeric, jsonb, timestamptz) TO service_role;

NOTIFY pgrst, 'reload schema';
```

- [ ] **Step 4: Run the scenarios, expect 15 `ok:` lines**

```bash
scripts/scratch-db.sh apply supabase/migrations/20261208120000_pos_offline_stock.sql
scripts/scratch-db.sh apply supabase/migrations/20261208120000_pos_offline_stock.sql   # idempotent
scripts/scratch-db.sh psql -f scripts/sql/pos-offline-stock-scenarios.sql 2>&1 | grep -E "ok:|FAILED|ERROR"
```
Expected: 15 `ok:` lines, no `FAILED`, no `ERROR`. If scenario 4 reports a different `uncosted_qty`, read `pos_stock_track` (batches are consumed first: 12 in stock minus 7 leaves 5, then 7 more takes 5 and owes 2) before changing a number.

- [ ] **Step 5: Drizzle mirror** — in `src/db/schema/pos.ts`: in `posStockBatches` and `posStockMovements`, after `createdAt`, add

```ts
    updatedAt: ts("updated_at").notNull().defaultNow(),
```
and at the end of the offline-sync section (after `posTombstones`):

```ts
// Offline stock (20261208120000): ids a till invented that were merged into an existing row, and
// the once-marks of the SQL wrappers.
export const posIdAliases = pgTable(
  "pos_id_aliases",
  {
    storeId: storeId(),
    clientId: uuid("client_id").notNull(),
    serverId: uuid("server_id").notNull(),
    entity: text("entity").notNull(),
    opId: uuid("op_id"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [unique("pos_id_aliases_pkey").on(t.storeId, t.clientId), index("idx_pos_id_aliases_since").on(t.storeId, t.createdAt)]
);

export const posOpDone = pgTable("pos_op_done", {
  opId: uuid("op_id").primaryKey(),
  storeId: storeId(),
  createdAt: ts("created_at").notNull().defaultNow(),
});
```

- [ ] **Step 6: Typecheck, commit**

```bash
npm run typecheck
git add -A && git commit -m "feat(pos-sync): aliases, once-marks and a dated stock adjustment (migration + scenarios)"
```
(trailer as in the ground rules)

---

## Task A2: Depends-on and aliases in the sync core (SERVER, test first)

**Files:**
- Modify: `src/lib/pos-sync.ts`, `src/lib/pos-sync.test.ts`, `src/lib/pos-sync-store.ts`, `src/validators/pos-sync.ts`, `src/routes/pos/sync/index.ts`

- [ ] **Step 1: Failing tests** — in `src/lib/pos-sync.test.ts`. The `deps()` helper (1A Task 3) gains `statusOf: async () => ({})`. Add:

```ts
import { dependencyOutcome } from "./pos-sync";

describe("depends on", () => {
  it("refuses an operation whose prerequisite was refused, in the same group as the root", () => {
    const o = dependencyOutcome(
      { op_id: "b", seq: 2, kind: "po.create", occurred_at: "t", needs: ["a"] },
      { a: { status: "rejected", kind: "product.create", code: "barcode_taken", error: "x", group: "root-1" } }
    );
    assert.equal(o!.status, "rejected");
    assert.equal(o!.code, "depends_on_rejected");
    assert.deepEqual((o!.result as { group: string }).group, "root-1");
    assert.deepEqual(o!.issues!.map((i) => [i.kind, i.severity, i.details.group, i.details.root_op_id, i.details.root_kind]), [["depends_on_rejected", "rejected", "root-1", "a", "product.create"]]);
  });
  it("a prerequisite refused for a dependency makes its own dependents share the group of the root", () => {
    const o = dependencyOutcome({ op_id: "c", seq: 3, kind: "po.receive", occurred_at: "t", needs: ["b"] }, { b: { status: "rejected", kind: "po.create", code: "depends_on_rejected", group: "root-1" } });
    assert.equal((o!.result as { group: string }).group, "root-1");
  });
  it("lets an operation through when every prerequisite was applied, and when it has none", () => {
    assert.equal(dependencyOutcome({ op_id: "b", seq: 2, kind: "k", occurred_at: "t", needs: ["a"] }, { a: { status: "applied", kind: "product.create" } }), null);
    assert.equal(dependencyOutcome({ op_id: "b", seq: 2, kind: "k", occurred_at: "t" }, {}), null);
  });
  it("refuses an operation whose prerequisite the server never received", () => {
    assert.equal(dependencyOutcome({ op_id: "b", seq: 2, kind: "k", occurred_at: "t", needs: ["a"] }, {})!.code, "depends_on_missing");
  });
  it("runOps records a dependent as refused without calling its handler", async () => {
    const d = deps();
    let called = 0;
    d.handlers["dep"] = async () => {
      called++;
      return { status: "applied" };
    };
    d.statusOf = async () => ({ a: { status: "rejected", kind: "product.create", code: "x", group: "a" } });
    const res = await runOps([{ ...op(1, "dep"), needs: ["a"] }], d);
    assert.equal(called, 0);
    assert.deepEqual([res[0].status, res[0].code], ["rejected", "depends_on_rejected"]);
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync.test.ts`.

- [ ] **Step 3: Implement** — `src/lib/pos-sync.ts`. `SyncOp` gains

```ts
  /** op_ids this operation needs: if one of them was refused, this one is refused with it. */
  needs?: string[];
```
Add (above `RunDeps`):

```ts
/** What the store knows about an earlier operation of this till (looked up by `needs`). */
export interface KnownOp {
  status: "applied" | "review" | "rejected" | "processing";
  kind: string;
  code?: string;
  error?: string;
  /** The root refusal this one belongs to (the op_id of the first refused operation of the chain). */
  group?: string;
}

/**
 * The outcome for an operation that cannot run because a prerequisite was refused (or never
 * arrived); null when it may run. The group is the root refusal's, so the review list shows the chain together.
 */
export function dependencyOutcome(op: SyncOp, known: Record<string, KnownOp>): OpOutcome | null {
  for (const id of op.needs ?? []) {
    const k = known[id];
    if (!k) {
      return {
        status: "rejected",
        code: "depends_on_missing",
        error: "An earlier record this one needs never reached Blink.",
        result: { group: id },
        issues: [{ kind: "depends_on_rejected", severity: "rejected", details: { group: id, root_op_id: id, root_kind: null, own_kind: op.kind, reason: "missing" } }],
      };
    }
    if (k.status === "rejected") {
      const group = k.group ?? id;
      return {
        status: "rejected",
        code: "depends_on_rejected",
        error: "An earlier record this one needs was refused.",
        result: { group },
        issues: [{ kind: "depends_on_rejected", severity: "rejected", details: { group, root_op_id: id, root_kind: k.kind, root_code: k.code ?? null, root_error: k.error ?? null, own_kind: op.kind } }],
      };
    }
  }
  return null;
}
```
`RunDeps` gains

```ts
  /** Earlier operations by id (only those named in `needs`). */
  statusOf(opIds: string[]): Promise<Record<string, KnownOp>>;
```
In `runOps`, directly after the `claim.state === "busy"` block and before `const handler = …`, insert:

```ts
    if (op.needs?.length) {
      let blocked: OpOutcome | null;
      try {
        blocked = dependencyOutcome(op, await deps.statusOf(op.needs));
      } catch (e) {
        console.error("[pos sync] dependency lookup failed", op.op_id, e instanceof Error ? e.message : e);
        try {
          await deps.release(op);
        } catch {
          /* the claim goes stale and is taken over */
        }
        retryFrom(i);
        break;
      }
      if (blocked) {
        try {
          await deps.finish(op, blocked);
        } catch (e) {
          console.error("[pos sync] finish failed", op.kind, op.op_id, e instanceof Error ? e.message : e);
          retryFrom(i);
          break;
        }
        results.push(toResult(op, blocked, false));
        continue;
      }
    }
```
`src/lib/pos-sync-store.ts` — inside `opStore(...)`'s returned object add (and import `KnownOp`):

```ts
    async statusOf(opIds: string[]): Promise<Record<string, KnownOp>> {
      const { data, error } = await supabaseAdmin.from("pos_sync_ops").select("op_id, kind, status, result").eq("store_id", storeId).in("op_id", opIds);
      if (error) throw new Error(error.message);
      const out: Record<string, KnownOp> = {};
      for (const r of data ?? []) {
        const res = (r.result ?? {}) as { code?: string; error?: string; result?: { group?: string } };
        out[r.op_id as string] = { status: r.status as KnownOp["status"], kind: r.kind as string, code: res.code, error: res.error, group: res.result?.group };
      }
      return out;
    },
```
and, at the bottom of the file:

```ts
/** Ids a till invented that were merged into an existing row (pos_id_aliases), loaded once per request. */
export function aliasResolver(storeId: string) {
  const cache = new Map<string, string>();
  return {
    /** The real id: the alias target when the till's id was merged, else the id itself. */
    async resolve(id: string): Promise<string> {
      const hit = cache.get(id);
      if (hit) return hit;
      const { data, error } = await supabaseAdmin.from("pos_id_aliases").select("server_id").eq("store_id", storeId).eq("client_id", id).maybeSingle();
      if (error) throw new Error(error.message);
      const real = (data?.server_id as string | undefined) ?? id;
      cache.set(id, real);
      return real;
    },
    async record(entity: "product" | "supplier", clientId: string, serverId: string, opId: string): Promise<void> {
      const { error } = await supabaseAdmin.from("pos_id_aliases").upsert({ store_id: storeId, client_id: clientId, server_id: serverId, entity, op_id: opId }, { onConflict: "store_id,client_id" });
      if (error) throw new Error(error.message);
      cache.set(clientId, serverId);
    },
  };
}
```
The handlers get the resolver through the context: `OpContext` gains `aliases: ReturnType<typeof aliasResolver>`; in `src/routes/pos/sync/index.ts` push handler, the `ctx` becomes `{ storeId, deviceId: device.id, actorUserId: c.get("userId"), aliases: aliasResolver(storeId) }` (and `RunDeps["ctx"]`'s `Omit<…>` list is unchanged). In the test helper `deps()` add `aliases: { resolve: async (id) => id, record: async () => {} }` to `ctx`.

`src/validators/pos-sync.ts`: inside the `op` object add `needs: z.array(z.string().uuid()).max(100).optional().openapi({ description: "op_ids this operation depends on" }),`.

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx tsx --test src/lib/pos-sync.test.ts && npm run typecheck && npm test && npm run openapi
git add -A && git commit -m "feat(pos-sync): operations can depend on earlier ones; aliases for merged rows"
```

---

## Task A3: Field-by-field merge rules (SERVER, pure, test first)

Shared by products here and suppliers in 3B.

**Files:**
- Create: `src/lib/pos-sync-merge.ts`, `src/lib/pos-sync-merge.test.ts`

- [ ] **Step 1: Failing tests** — `src/lib/pos-sync-merge.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sameValue, splitEdit, unchangedSince } from "./pos-sync-merge";

describe("sameValue", () => {
  it("treats null, undefined and empty text as the same nothing", () => {
    assert.equal(sameValue(null, ""), true);
    assert.equal(sameValue(undefined, null), true);
    assert.equal(sameValue("a", "a "), false);
  });
  it("compares numbers to the cent / the gram and arrays in order", () => {
    assert.equal(sameValue(110, "110.00"), true);
    assert.equal(sameValue(2.5004, 2.5), true);
    assert.equal(sameValue(2.5, 2.6), false);
    assert.equal(sameValue(["1", "2"], ["1", "2"]), true);
    assert.equal(sameValue(["1", "2"], ["2", "1"]), false);
  });
  it("compares dates by day", () => {
    assert.equal(sameValue("2026-12-05", "2026-12-05T10:00:00Z"), true);
  });
});

describe("splitEdit", () => {
  const fields = ["title", "pos_price", "category"] as const;
  it("applies a field nobody changed since the till saw it", () => {
    const r = splitEdit(fields, { title: "Milk", pos_price: 110, category: "" }, { pos_price: 110 }, { pos_price: 120 });
    assert.deepEqual(r.apply, { pos_price: 120 });
    assert.deepEqual(r.conflicts, []);
  });
  it("keeps the server value when it changed, and reports both values", () => {
    const r = splitEdit(fields, { title: "Milk", pos_price: 130, category: "" }, { pos_price: 110 }, { pos_price: 120 });
    assert.deepEqual(r.apply, {});
    assert.deepEqual(r.conflicts, [{ field: "pos_price", base: 110, mine: 120, theirs: 130 }]);
  });
  it("is not a conflict when the server already has the new value", () => {
    const r = splitEdit(fields, { title: "Milk", pos_price: 120, category: "" }, { pos_price: 110 }, { pos_price: 120 });
    assert.deepEqual(r.apply, {});
    assert.deepEqual(r.conflicts, []);
    assert.deepEqual(r.same, ["pos_price"]);
  });
  it("splits several fields independently and ignores fields it does not know", () => {
    const r = splitEdit(fields, { title: "Whole milk", pos_price: 110, category: "Dairy" }, { title: "Milk", category: "" }, { title: "Milk 1L", category: "Dairy" } as never);
    assert.deepEqual(r.apply, {});
    assert.deepEqual(r.conflicts.map((c) => c.field), ["title"]);
    assert.deepEqual(r.same, ["category"]);
    assert.deepEqual(splitEdit(fields, { title: "a" } as never, {} as never, { nope: 1 } as never).apply, {});
  });
});

describe("unchangedSince", () => {
  it("is ok when every field the till knew is still the same", () => {
    assert.deepEqual(unchangedSince(["title", "category"], { title: "Milk", category: "" }, { title: "Milk", category: null }), { ok: true });
  });
  it("lists what changed", () => {
    const r = unchangedSince(["title", "category"], { title: "Milk 1L", category: "" }, { title: "Milk" });
    assert.equal(r.ok, false);
    assert.deepEqual(r.ok ? [] : r.fields, [{ field: "title", base: "Milk", theirs: "Milk 1L" }]);
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync-merge.test.ts`.

- [ ] **Step 3: Implement** — `src/lib/pos-sync-merge.ts`

```ts
// Blink POS offline sync — field-by-field merge of an edit made on a till (spec §5: "Edit of a
// product, customer, supplier, category, setting"). Pure. The row's `updated_at` is NOT used: it moves on
// every sale and every stock change, so "unchanged since" is judged on the fields a screen can edit.

const nothing = (v: unknown) => v === null || v === undefined || v === "";

/** Equal as the screens see it: null = "" = missing, numbers to 3 decimals, arrays in order, dates by day. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (nothing(a) || nothing(b)) return nothing(a) && nothing(b);
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameValue(x, b[i]));
  }
  if (typeof a === "boolean" || typeof b === "boolean") return a === b;
  const na = typeof a === "number" || /^-?\d+(\.\d+)?$/.test(String(a)) ? Number(a) : NaN;
  const nb = typeof b === "number" || /^-?\d+(\.\d+)?$/.test(String(b)) ? Number(b) : NaN;
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return Math.abs(na - nb) < 0.0005;
  const day = /^\d{4}-\d{2}-\d{2}/;
  if (day.test(String(a)) && day.test(String(b))) return String(a).slice(0, 10) === String(b).slice(0, 10);
  return String(a) === String(b);
}

export interface Conflict {
  field: string;
  /** What the till saw when the person started editing. */
  base: unknown;
  /** What the person typed on the till. */
  mine: unknown;
  /** What the server has now (kept). */
  theirs: unknown;
}

/**
 * Splits an edit: `apply` = the fields safe to write; `conflicts` = the fields somebody else changed
 * meanwhile (server value stays); `same` = fields whose server value already is the new one.
 */
export function splitEdit<F extends string>(
  fields: readonly F[],
  current: Partial<Record<F, unknown>>,
  base: Partial<Record<F, unknown>>,
  changes: Partial<Record<F, unknown>>
): { apply: Partial<Record<F, unknown>>; conflicts: Conflict[]; same: F[] } {
  const apply: Partial<Record<F, unknown>> = {};
  const conflicts: Conflict[] = [];
  const same: F[] = [];
  for (const f of fields) {
    if (!(f in changes)) continue;
    const mine = changes[f];
    const theirs = current[f];
    if (sameValue(theirs, mine)) same.push(f);
    else if (sameValue(theirs, base[f])) apply[f] = mine;
    else conflicts.push({ field: f, base: base[f] ?? null, mine, theirs });
  }
  return { apply, conflicts, same };
}

/** For a delete: did anything the till knew about change? Only the fields present in `base` are compared. */
export function unchangedSince<F extends string>(
  fields: readonly F[],
  current: Partial<Record<F, unknown>>,
  base: Partial<Record<F, unknown>>
): { ok: true } | { ok: false; fields: { field: string; base: unknown; theirs: unknown }[] } {
  const changed = fields.filter((f) => f in base && !sameValue(current[f], base[f])).map((f) => ({ field: f as string, base: base[f] ?? null, theirs: current[f] ?? null }));
  return changed.length ? { ok: false, fields: changed } : { ok: true };
}
```

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx tsx --test src/lib/pos-sync-merge.test.ts && npm run typecheck
git add -A && git commit -m "feat(pos-sync): field-by-field merge rules"
```

---

## Task A4: Product, category and stock operations (SERVER, test first)

**Files:**
- Create: `src/lib/pos-sync-catalog.ts`, `src/lib/pos-sync-catalog.test.ts`
- Modify: `src/lib/pos-sync-handlers.ts`, `src/routes/pos/catalog/product-ops.ts`, `src/routes/pos/catalog/categories.ts`

- [ ] **Step 1: Failing tests** — `src/lib/pos-sync-catalog.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  adjustOutcome,
  canWriteCatalog,
  categoryDeletePayload,
  categorySavePayload,
  conflictOutcome,
  productCreatePayload,
  productDeletePayload,
  productFieldValues,
  productUpdatePayload,
  rejectWithIssue,
  stockAdjustPayload,
} from "./pos-sync-catalog";

const id = "c0000000-0000-4000-8000-000000000001";

describe("payloads", () => {
  it("product.create needs a client id, a title and a barcode", () => {
    assert.equal(productCreatePayload.safeParse({ product_id: id, title: "Milk", barcodes: ["111"], pos_price: 110 }).success, true);
    assert.equal(productCreatePayload.safeParse({ product_id: id, title: "Milk", barcodes: [], pos_price: 110 }).success, false);
  });
  it("product.update carries what the till saw and what it wants, and refuses an empty edit", () => {
    assert.equal(productUpdatePayload.safeParse({ product_id: id, base: { pos_price: 110 }, changes: { pos_price: 120 } }).success, true);
    assert.equal(productUpdatePayload.safeParse({ product_id: id, base: {}, changes: {} }).success, false);
    assert.equal(productUpdatePayload.safeParse({ product_id: id, base: {}, changes: { stock: 5 } }).success, false, "stock is never edited");
  });
  it("stock.adjust is a difference with a reason; an absolute stock cannot be sent", () => {
    assert.equal(stockAdjustPayload.safeParse({ product_id: id, direction: "in", qty: 3, sub_reason: "found", unit_cost: 80 }).success, true);
    assert.equal(stockAdjustPayload.safeParse({ product_id: id, direction: "out", qty: 1, sub_reason: "damaged" }).success, true);
    assert.equal(stockAdjustPayload.safeParse({ product_id: id, direction: "out", qty: 1, sub_reason: "found" }).success, false);
    assert.equal(stockAdjustPayload.safeParse({ product_id: id, direction: "in", qty: 3, sub_reason: "found", set_to: 12 }).success, false);
    assert.equal(stockAdjustPayload.safeParse({ product_id: id, direction: "in", qty: 0, sub_reason: "found" }).success, false);
  });
  it("category payloads", () => {
    assert.equal(categorySavePayload.safeParse({ name: "Dairy", rename_from: "Milk products" }).success, true);
    assert.equal(categoryDeletePayload.safeParse({ name: "" }).success, false);
    assert.equal(productDeletePayload.safeParse({ product_id: id, base: { title: "Milk" } }).success, true);
  });
});

describe("rules", () => {
  it("only the owner and a manager write the catalog", () => {
    assert.deepEqual([null, "manager", "cashier", "repair"].map((r) => canWriteCatalog(r as never)), [true, true, false, false]);
  });
  it("reads a product row the way the screens compare it", () => {
    const v = productFieldValues({
      title: "Milk", description: null, brand: "", category: "Dairy", barcode: "111", barcodes: [{ code: "222", created_at: "2" }, { code: "111", created_at: "1" }],
      price: "120.00", pos_price: "110.00", cost_price: null, min_stock: "2.000", sale_unit: "EACH", production_date: null, expiry_date: "2026-12-30", is_available: true, photos: ["a.jpg"], image: "",
    });
    assert.deepEqual(v, {
      title: "Milk", description: null, brand: "", category: "Dairy", barcodes: ["111", "222"], pos_price: 110, online_price: 120, cost_price: null,
      min_stock: 2, sale_unit: "each", production_date: null, expiry_date: "2026-12-30", is_available: true, image: "a.jpg",
    });
  });
});

describe("outcomes", () => {
  it("an edit with conflicts is a review item with both values, and says what was applied", () => {
    const o = conflictOutcome("product", { id, title: "Milk" }, [{ field: "pos_price", base: 110, mine: 120, theirs: 130 }], ["title"]);
    assert.equal(o.status, "review");
    assert.deepEqual(o.issues!.map((i) => [i.kind, i.severity, i.details.entity, i.details.entity_id]), [["edit_conflict", "review", "product", id]]);
    assert.deepEqual((o.issues![0].details.fields as unknown[]).length, 1);
    assert.deepEqual((o.result as { applied: string[] }).applied, ["title"]);
  });
  it("an edit without conflicts is applied", () => {
    assert.equal(conflictOutcome("product", { id, title: "Milk" }, [], ["title"]).status, "applied");
  });
  it("a refusal always comes with a review item and its own group", () => {
    const o = rejectWithIssue("op-1", "product.update", "product_not_found", "Product not found.", { title: "Milk" });
    assert.equal(o.status, "rejected");
    assert.deepEqual(o.issues![0], { kind: "rejected_op", severity: "rejected", details: { group: "op-1", own_kind: "product.update", code: "product_not_found", error: "Product not found.", title: "Milk" } });
    assert.deepEqual(o.result, { group: "op-1" });
  });
  it("a stock adjustment on a repeat is applied quietly; an arrival past zero is not flagged", () => {
    assert.equal(adjustOutcome({ duplicate: true }).status, "applied");
    assert.deepEqual(adjustOutcome({ duplicate: false, id: "m1", qty_after: -2 }).issues, []);
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync-catalog.test.ts` → `Cannot find module`.

- [ ] **Step 3: Additive edits of live files (decision 4)**

`src/routes/pos/catalog/product-ops.ts` — in `ProductInput` add `/** Offline tills choose the id of a new product (a client UUID). Online routes never set it. */ id?: string;` and in `createProduct`, in the `.insert({` object, add as its first property:

```ts
      ...(body.id ? { id: body.id } : {}),
```
`src/routes/pos/catalog/categories.ts` — add `export` to `toMenu`, `same` and `saveMenu` (keywords only).
`src/routes/pos/catalog/shared.ts` is read as it is (`categoryList`, `loadProduct`, `PRODUCT_SELECT` are already exported).

- [ ] **Step 4: Implement** — `src/lib/pos-sync-catalog.ts`

```ts
// Blink POS offline sync — product, category and stock operations: payloads, how a stored row is compared,
// and the outcomes. Pure; the handlers are in pos-sync-handlers.ts and call the same code as the online routes.
import { z } from "zod";
import { ADJUST_IN_REASONS, ADJUST_OUT_REASONS } from "./pos-inventory";
import { dateOnly, normalizeSaleUnit, productBarcodes, SALE_UNITS } from "./pos-catalog";
import type { PosStaffRole } from "./pos-auth";
import type { Conflict } from "./pos-sync-merge";
import type { OpOutcome } from "./pos-sync";

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** The fields of a product a screen can edit. Stock is deliberately absent: it only moves by a difference. */
const FIELD_SCHEMAS = {
  title: z.string().trim().min(1).max(200),
  description: z.string().nullable(),
  brand: z.string(),
  category: z.string().trim(),
  barcodes: z.array(z.string().trim().min(1).max(64)).min(1).max(20),
  pos_price: z.number().nonnegative(),
  online_price: z.number().positive(),
  cost_price: z.number().nonnegative().nullable(),
  min_stock: z.number().nonnegative(),
  sale_unit: z.enum(SALE_UNITS),
  production_date: day.nullable(),
  expiry_date: day.nullable(),
  is_available: z.boolean(),
  image: z.string(),
} as const;
export type ProductField = keyof typeof FIELD_SCHEMAS;
export const PRODUCT_FIELDS = Object.keys(FIELD_SCHEMAS) as ProductField[];
const partialFields = z.object(FIELD_SCHEMAS).partial().strict();
/** What the till believed a field was: only compared, never written, so any value (null included) is accepted. */
const baseFields = z.object(Object.fromEntries(PRODUCT_FIELDS.map((f) => [f, z.unknown()])) as Record<ProductField, z.ZodUnknown>).partial().strict();

export const productCreatePayload = z
  .object({
    product_id: uuid,
    title: FIELD_SCHEMAS.title,
    barcodes: FIELD_SCHEMAS.barcodes,
    pos_price: FIELD_SCHEMAS.pos_price,
    online_price: FIELD_SCHEMAS.online_price.optional(),
    cost_price: FIELD_SCHEMAS.cost_price.optional(),
    stock: z.number().nonnegative().optional(),
    min_stock: FIELD_SCHEMAS.min_stock.optional(),
    category: FIELD_SCHEMAS.category.optional(),
    sale_unit: FIELD_SCHEMAS.sale_unit.optional(),
    image: FIELD_SCHEMAS.image.optional(),
    description: FIELD_SCHEMAS.description.optional(),
    brand: FIELD_SCHEMAS.brand.optional(),
    production_date: FIELD_SCHEMAS.production_date.optional(),
    expiry_date: FIELD_SCHEMAS.expiry_date.optional(),
  })
  .strict();

export const productUpdatePayload = z
  .object({
    product_id: uuid,
    /** What the till believed each changed field was. */
    base: baseFields,
    changes: partialFields.refine((c) => Object.keys(c).length > 0, "Nothing to change."),
  })
  .strict();

export const productDeletePayload = z.object({ product_id: uuid, /** The editable fields the till knew when the person pressed delete. */ base: baseFields }).strict();

export const stockAdjustPayload = z
  .discriminatedUnion("direction", [
    z.object({
      product_id: uuid,
      direction: z.literal("in"),
      qty: z.number().positive().max(1_000_000),
      sub_reason: z.enum(ADJUST_IN_REASONS),
      unit_cost: z.number().positive().max(100_000_000).optional(),
      expiry_date: day.optional(),
      note: z.string().trim().max(300).optional(),
    }).strict(),
    z.object({
      product_id: uuid,
      direction: z.literal("out"),
      qty: z.number().positive().max(1_000_000),
      sub_reason: z.enum(ADJUST_OUT_REASONS),
      note: z.string().trim().max(300).optional(),
    }).strict(),
  ]);

export const categorySavePayload = z.object({ name: z.string().trim().min(1).max(100), rename_from: z.string().trim().min(1).optional() }).strict();
export const categoryDeletePayload = z.object({ name: z.string().trim().min(1) }).strict();

/** Catalog writes are the owner's and managers' (`requirePosRole("manager")` online; the owner has no staff role). */
export const canWriteCatalog = (role: PosStaffRole | null) => role === null || role === "manager";

/** A store_products row (with its pos_barcodes) as the editable fields, ready to compare with what a till sent. */
export function productFieldValues(row: any): Record<ProductField, unknown> {
  const extra = [...(row.barcodes ?? [])].sort((a: any, b: any) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""))).map((b: any) => b.code);
  const nn = (v: unknown) => (v == null ? null : Number(v));
  return {
    title: row.title,
    description: row.description ?? null,
    brand: row.brand ?? "",
    category: row.category ?? "",
    barcodes: productBarcodes(row.barcode, extra),
    pos_price: nn(row.pos_price),
    online_price: Number(row.price ?? 0),
    cost_price: nn(row.cost_price),
    min_stock: Number(row.min_stock ?? 0),
    sale_unit: normalizeSaleUnit(row.sale_unit) ?? "each",
    production_date: dateOnly(row.production_date),
    expiry_date: dateOnly(row.expiry_date),
    is_available: row.is_available ?? true,
    image: (row.photos ?? [])[0] ?? row.image ?? "",
  };
}

/** Refused for good, and listed for the owner (with the group so dependents can join it). */
export function rejectWithIssue(opId: string, ownKind: string, code: string, error: string, details: Record<string, unknown> = {}): OpOutcome {
  return {
    status: "rejected",
    code,
    error,
    result: { group: opId },
    issues: [{ kind: "rejected_op", severity: "rejected", details: { group: opId, own_kind: ownKind, code, error, ...details } }],
  };
}

/** The result of an edit: applied, or review when somebody else changed a field meanwhile. */
export function conflictOutcome(entity: "product" | "supplier", row: { id: string; title: string }, conflicts: Conflict[], applied: string[]): OpOutcome {
  if (!conflicts.length) return { status: "applied", result: { applied } };
  return {
    status: "review",
    result: { applied },
    issues: [{ kind: "edit_conflict", severity: "review", details: { entity, entity_id: row.id, title: row.title, fields: conflicts, applied } }],
  };
}

/** pos_stock_adjust_offline answered. A repeat is success. */
export function adjustOutcome(r: { duplicate: boolean; id?: string; qty_after?: number }): OpOutcome {
  return { status: "applied", result: r.duplicate ? { duplicate: true } : { movement_id: r.id, stock: r.qty_after }, issues: [] };
}
```
(`ADJUST_IN_REASONS` / `ADJUST_OUT_REASONS` are exported from `src/lib/pos-inventory.ts`; `dateOnly`, `SALE_UNITS`, `normalizeSaleUnit`, `productBarcodes` from `pos-catalog.ts`.)

- [ ] **Step 5: The handlers** — `src/lib/pos-sync-handlers.ts`. Add imports

```ts
import { createProduct, updateProduct, type ProductInput } from "../routes/pos/catalog/product-ops";
import { same, saveMenu, toMenu } from "../routes/pos/catalog/categories";
import { categoryList, loadProduct } from "../routes/pos/catalog/shared";
import { parsePosDbError } from "./pos-sales";
import { normalizeBarcodes } from "./pos-catalog";
import { splitEdit, unchangedSince } from "./pos-sync-merge";
import {
  adjustOutcome, canWriteCatalog, categoryDeletePayload, categorySavePayload, conflictOutcome, PRODUCT_FIELDS, productCreatePayload,
  productDeletePayload, productFieldValues, productUpdatePayload, rejectWithIssue, stockAdjustPayload,
} from "./pos-sync-catalog";
```
(`parsePosDbError` and `notifyLowStock` are already imported by 1A.) Add to the `SYNC_HANDLERS` object:

```ts
  /**
   * A product made on a till. Same barcode as an existing product: the till's product is merged into it
   * (alias + info), nothing is created. Otherwise created through the online code with the till's id.
   */
  "product.create": async (ctx, payload) => {
    if (!canWriteCatalog(ctx.staffRole)) return rejectWithIssue(ctx.opId, "product.create", "pos_role_denied", "Only the owner or a manager can add products.");
    const parsed = productCreatePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "product.create", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid product.");
    const p = parsed.data;
    if (await loadProduct(ctx.storeId, p.product_id)) return { status: "applied", result: { product_id: p.product_id, duplicate: true } };

    const codes = normalizeBarcodes(p.barcodes);
    const { data: hit, error: hitErr } = await supabaseAdmin.from("pos_barcodes").select("product_id").eq("store_id", ctx.storeId).in("code", codes).limit(1);
    if (hitErr) throw new Error(hitErr.message);
    if (hit?.[0]) {
      const existing = await loadProduct(ctx.storeId, hit[0].product_id as string);
      await ctx.aliases.record("product", p.product_id, hit[0].product_id as string, ctx.opId);
      return {
        status: "applied",
        result: { product_id: hit[0].product_id, merged: true },
        issues: [{ kind: "product_merged", severity: "info", details: { title: p.title, existing_title: existing?.title ?? p.title, barcode: codes.find((c) => c) ?? "", entity_id: hit[0].product_id } }],
      };
    }

    const { product_id, ...rest } = p;
    const r = await createProduct({ storeId: ctx.storeId, userId: ctx.actorUserId }, { ...rest, barcodes: codes, id: product_id } satisfies ProductInput);
    if (!r.ok) return rejectWithIssue(ctx.opId, "product.create", r.code ?? "create_failed", r.error, { title: p.title });
    return { status: "applied", result: { product_id: r.id } };
  },

  /** Field-by-field edit: see pos-sync-merge.ts. Goes through updateProduct, so the online price keeps Blink's review. */
  "product.update": async (ctx, payload) => {
    if (!canWriteCatalog(ctx.staffRole)) return rejectWithIssue(ctx.opId, "product.update", "pos_role_denied", "Only the owner or a manager can edit products.");
    const parsed = productUpdatePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "product.update", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid edit.");
    const id = await ctx.aliases.resolve(parsed.data.product_id);
    const existing = await loadProduct(ctx.storeId, id);
    if (!existing) return rejectWithIssue(ctx.opId, "product.update", "product_not_found", "The product was deleted before this edit arrived.", { entity_id: id });

    const split = splitEdit(PRODUCT_FIELDS, productFieldValues(existing), parsed.data.base, parsed.data.changes);
    if (Object.keys(split.apply).length) {
      // No expected_updated_at: the per-field check above replaced it.
      const r = await updateProduct({ storeId: ctx.storeId, userId: ctx.actorUserId }, existing, split.apply as ProductInput);
      if (!r.ok) return rejectWithIssue(ctx.opId, "product.update", r.code ?? "update_failed", r.error, { title: existing.title, entity_id: id, field: r.field ?? null });
    }
    const out = conflictOutcome("product", { id, title: existing.title }, split.conflicts, [...Object.keys(split.apply), ...split.same]);
    // A different online price is a suggestion, not a change: tell the owner it went to review / was auto-accepted.
    if ("online_price" in split.apply) {
      const after = await loadProduct(ctx.storeId, id);
      if (after && Number(after.price) !== Number(split.apply.online_price)) {
        out.issues = [...(out.issues ?? []), { kind: "price_suggested", severity: "info", details: { entity_id: id, title: after.title, suggested: split.apply.online_price, current: Number(after.price) } }];
      }
    }
    return out;
  },

  /** Delete only when none of the fields the till knew changed; sales history keeps its lines (product_id -> null). */
  "product.delete": async (ctx, payload) => {
    if (!canWriteCatalog(ctx.staffRole)) return rejectWithIssue(ctx.opId, "product.delete", "pos_role_denied", "Only the owner or a manager can delete products.");
    const parsed = productDeletePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "product.delete", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid delete.");
    const id = await ctx.aliases.resolve(parsed.data.product_id);
    const existing = await loadProduct(ctx.storeId, id);
    if (!existing) return { status: "applied", result: { already_gone: true } };
    const same = unchangedSince(PRODUCT_FIELDS, productFieldValues(existing), parsed.data.base);
    if (!same.ok) return rejectWithIssue(ctx.opId, "product.delete", "changed_since", "The product was changed by someone else, so it was not deleted.", { entity: "product", entity_id: id, title: existing.title, fields: same.fields });
    const { error } = await supabaseAdmin.from("store_products").delete().eq("id", id).eq("store_id", ctx.storeId);
    if (error) throw new Error(error.message);
    return { status: "applied", result: { deleted: id } };
  },

  /** Add a category, or rename one (its products follow). A name that already exists is success. */
  "category.save": async (ctx, payload) => {
    if (!canWriteCatalog(ctx.staffRole)) return rejectWithIssue(ctx.opId, "category.save", "pos_role_denied", "Only the owner or a manager can change categories.");
    const parsed = categorySavePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "category.save", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid category.");
    const { name, rename_from } = parsed.data;
    const names = (await categoryList(ctx.storeId)).categories.map((c) => c.name);
    if (names.some((n) => same(n, name) && n !== rename_from)) return { status: "applied", result: { already_exists: true } };
    let next: string[];
    if (rename_from) {
      if (!names.includes(rename_from)) return rejectWithIssue(ctx.opId, "category.save", "category_not_found", "The category was deleted before this rename arrived.", { name: rename_from });
      if (rename_from !== name) await supabaseAdmin.from("store_products").update({ category: name }).eq("store_id", ctx.storeId).eq("category", rename_from);
      next = names.map((n) => (n === rename_from ? name : n));
    } else {
      next = [...names, name];
    }
    const { error } = await saveMenu(ctx.storeId, next);
    if (error) throw new Error(error.message);
    return { status: "applied", result: { name } };
  },

  /** Products in a removed category become uncategorised (as online). A category already gone is success. */
  "category.delete": async (ctx, payload) => {
    if (!canWriteCatalog(ctx.staffRole)) return rejectWithIssue(ctx.opId, "category.delete", "pos_role_denied", "Only the owner or a manager can change categories.");
    const parsed = categoryDeletePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "category.delete", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid category.");
    const names = (await categoryList(ctx.storeId)).categories.map((c) => c.name);
    if (!names.includes(parsed.data.name)) return { status: "applied", result: { already_gone: true } };
    await supabaseAdmin.from("store_products").update({ category: "" }).eq("store_id", ctx.storeId).eq("category", parsed.data.name);
    const { error } = await saveMenu(ctx.storeId, names.filter((n) => n !== parsed.data.name));
    if (error) throw new Error(error.message);
    return { status: "applied", result: { deleted: parsed.data.name } };
  },

  /** Stock moves by a DIFFERENCE, dated when it happened (pos_stock_adjust_offline). Counts ("set to 12") do not exist. */
  "stock.adjust": async (ctx, payload) => {
    if (!canWriteCatalog(ctx.staffRole)) return rejectWithIssue(ctx.opId, "stock.adjust", "pos_role_denied", "Only the owner or a manager can adjust stock.");
    const parsed = stockAdjustPayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "stock.adjust", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid adjustment.");
    const b = parsed.data;
    const productId = await ctx.aliases.resolve(b.product_id);
    const ctxJson = {
      reason: b.direction === "in" ? "adjustment_in" : "adjustment_out",
      sub_reason: b.sub_reason,
      note: b.note ?? null,
      staff: ctx.staffId,
      actor: ctx.actorUserId,
      source: "adjustment",
      unit_cost: b.direction === "in" ? (b.unit_cost ?? null) : null,
      expiry: b.direction === "in" ? (b.expiry_date ?? null) : null,
    };
    const { data, error } = await supabaseAdmin.rpc("pos_stock_adjust_offline", {
      p_store: ctx.storeId,
      p_op: ctx.opId,
      p_product: productId,
      p_delta: b.direction === "in" ? b.qty : -b.qty,
      p_ctx: ctxJson,
      p_at: ctx.occurredAt,
    });
    if (error || !data) {
      const known = parsePosDbError(error?.message);
      if (known) return rejectWithIssue(ctx.opId, "stock.adjust", known.code, known.message, { entity_id: productId });
      throw new Error(error?.message ?? "pos_stock_adjust_offline returned nothing");
    }
    const mv = data as { duplicate: boolean; id?: string; qty_before?: number; qty_after?: number };
    if (!mv.duplicate && b.direction === "out") await notifyLowStock(ctx.storeId, [{ productId, before: Number(mv.qty_before ?? 0) }]);
    return adjustOutcome(mv);
  },
```

- [ ] **Step 6: Verify and commit**

```bash
npx tsx --test src/lib/pos-sync-catalog.test.ts && npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): product, category and stock operations"
```
Expected: 9 new tests pass; the existing catalog route tests are unchanged and green (the `id` edit is additive).

---

## Task A5: Pull — richer products, categories, aliases, cost tables (SERVER, test first)

**Files:**
- Modify: `src/lib/pos-sync-pull.ts`, `src/lib/pos-sync-pull.test.ts`

- [ ] **Step 1: Failing tests** — in `src/lib/pos-sync-pull.test.ts` (1A Task 5). Update the first product test's expected object (add the new fields) and add the rest:

```ts
import { costAccess, toCostRow, toLocalBatch, toLocalMovement, PULL_TABLES, tillProductRow } from "./pos-sync-pull";

const base = {
  id: "p1", title: "Milk", image: "", photos: ["a.jpg"], category: "Dairy", barcode: "111", price: 120, pos_price: 110, cost_price: 80, stock: "8.000",
  min_stock: 2, sale_unit: "EACH", updated_at: "2026-12-06T10:00:00Z", created_at: "2026-01-01T00:00:00Z", description: "1 L", brand: "Candia",
  production_date: null, expiry_date: "2026-12-30", is_available: true, review_status: "approved", review_note: null, suggested_price: null,
  blink_price: 120, suggestion_status: null, library_product_id: null, barcodes: [{ code: "222", created_at: "2" }, { code: "111", created_at: "1" }],
};

describe("stage 3 pull", () => {
  it("gives the till every editable field of a product and still no cost field", () => {
    const row = tillProductRow(base);
    assert.deepEqual(row, {
      id: "p1", title: "Milk", image: "a.jpg", category: "Dairy", barcodes: ["111", "222"], price: 110, stock: 8, min_stock: 2, sale_unit: "each", updated_at: "2026-12-06T10:00:00Z",
      description: "1 L", photos: ["a.jpg"], brand: "Candia", pos_price: 110, online_price: 120, blink_price: 120, production_date: null, expiry_date: "2026-12-30",
      is_available: true, review_status: "approved", review_note: null, suggested_price: null, suggestion_status: null, library_product_id: null, created_at: "2026-01-01T00:00:00Z",
    });
    assert.equal("cost_price" in row, false);
  });
  it("builds a cost row from the product and the batch summary", () => {
    assert.deepEqual(
      toCostRow({ id: "p1", cost_price: "80.00", updated_at: "u" }, { avg_cost: "82.50", value_at_cost: "660", unknown_qty: "0", next_expiry: "2026-12-30" }),
      { id: "p1", last_cost: 80, avg_cost: 82.5, value_at_cost: 660, unknown_qty: 0, next_expiry: "2026-12-30", updated_at: "u" }
    );
    assert.deepEqual(toCostRow({ id: "p2", cost_price: null, updated_at: "u" }, undefined), { id: "p2", last_cost: null, avg_cost: null, value_at_cost: 0, unknown_qty: 0, next_expiry: null, updated_at: "u" });
  });
  it("shapes a batch and a movement for the till", () => {
    assert.deepEqual(toLocalBatch({ id: "b1", product_id: "p1", received_qty: "3", remaining_qty: "3", covered_qty: "0", unit_cost: "80", expiry_date: null, source: "adjustment", source_id: null, supplier_id: null, received_at: "r", updated_at: "u" }),
      { id: "b1", product_id: "p1", received_qty: 3, remaining_qty: 3, covered_qty: 0, unit_cost: 80, expiry_date: null, source: "adjustment", source_id: null, supplier_id: null, received_at: "r", updated_at: "u" });
    const m = toLocalMovement({ id: "m1", product_id: "p1", qty_change: "-1", qty_before: "13", qty_after: "12", reason: "adjustment_out", sub_reason: "damaged", ref_type: null, ref_id: null, uncosted_qty: "0", unknown_cost_qty: "0", cost_total: "80", reversed_at: null, note: "x", staff_id: "s1", staff: { name: "Amine" }, created_at: "c", updated_at: "u" });
    assert.deepEqual([m.qty_change, m.staff_name, m.cost_total], [-1, "Amine", 80]);
  });
  it("cost tables are restricted to the owner and managers, and are not part of the normal pull", () => {
    assert.deepEqual([null, "manager", "cashier", "repair"].map((r) => costAccess(r as never)), [true, true, false, false]);
    const restricted = PULL_TABLES.filter((t) => t.restricted).map((t) => t.name).sort();
    assert.deepEqual(restricted, ["product_costs", "stock_batches", "stock_movements"]);
    assert.ok(["categories", "id_aliases"].every((n) => PULL_TABLES.some((t) => t.name === n && !t.restricted)));
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync-pull.test.ts`.

- [ ] **Step 3: Implement** — `src/lib/pos-sync-pull.ts`. `PullTable` gains `restricted?: "cost";`. Add near the top: `import { categoryList } from "../routes/pos/catalog/shared";` and

```ts
/** Who may receive the cost tables: the owner (no staff role) and managers. */
export const costAccess = (role: PosStaffRole | null) => role === null || role === "manager";

/** Days of stock movements (and emptied batches) a till copies on its first pull. */
const MOVEMENT_DAYS = Number(process.env.POS_SYNC_MOVEMENT_DAYS ?? 30) || 30;
const num = (v: unknown) => Number(v ?? 0);
const nnum = (v: unknown) => (v == null ? null : Number(v));
```
Replace `tillProductRow` and `PRODUCT_COLS` with:

```ts
/** A store_products row (with its pos_barcodes) as the till keeps it. NEVER a cost field. */
export function tillProductRow(row: any) {
  const extra = [...(row.barcodes ?? [])].sort((a: any, b: any) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""))).map((b: any) => b.code);
  const photos = (row.photos ?? []) as string[];
  return {
    id: row.id as string,
    title: row.title as string,
    image: (photos[0] ?? row.image ?? "") as string,
    category: (row.category ?? "") as string,
    barcodes: productBarcodes(row.barcode, extra),
    price: tillPrice(row.pos_price, row.price),
    stock: num(row.stock),
    min_stock: num(row.min_stock),
    sale_unit: normalizeSaleUnit(row.sale_unit) ?? "each",
    updated_at: row.updated_at as string,
    // Stage 3: what the inventory screens edit.
    description: (row.description ?? null) as string | null,
    photos,
    brand: (row.brand ?? "") as string,
    pos_price: nnum(row.pos_price),
    online_price: num(row.price),
    blink_price: nnum(row.blink_price),
    production_date: dateOnly(row.production_date),
    expiry_date: dateOnly(row.expiry_date),
    is_available: (row.is_available ?? true) as boolean,
    review_status: (row.review_status ?? "approved") as string,
    review_note: (row.review_note ?? null) as string | null,
    suggested_price: nnum(row.suggested_price),
    suggestion_status: (row.suggestion_status ?? null) as string | null,
    library_product_id: (row.library_product_id ?? null) as string | null,
    created_at: row.created_at as string,
  };
}

const PRODUCT_COLS =
  "id, title, description, brand, image, photos, category, barcode, price, pos_price, blink_price, stock, min_stock, sale_unit, production_date, expiry_date, is_available, review_status, review_note, suggested_price, suggestion_status, library_product_id, created_at, updated_at, barcodes:pos_barcodes(code, created_at)";

/** The cost picture of one product: last cost (the product row) + what the batches on the shelf say. */
export function toCostRow(product: { id: string; cost_price: unknown; updated_at: string }, s: { avg_cost?: unknown; value_at_cost?: unknown; unknown_qty?: unknown; next_expiry?: unknown } | undefined) {
  const last = Number(product.cost_price ?? 0);
  return {
    id: product.id,
    last_cost: last > 0 ? last : null,
    avg_cost: nnum(s?.avg_cost),
    value_at_cost: num(s?.value_at_cost),
    unknown_qty: num(s?.unknown_qty),
    next_expiry: (s?.next_expiry ?? null) as string | null,
    updated_at: product.updated_at,
  };
}

export function toLocalBatch(b: any) {
  return {
    id: b.id as string, product_id: b.product_id as string, received_qty: num(b.received_qty), remaining_qty: num(b.remaining_qty), covered_qty: num(b.covered_qty),
    unit_cost: nnum(b.unit_cost), expiry_date: (b.expiry_date ?? null) as string | null, source: b.source as string, source_id: (b.source_id ?? null) as string | null,
    supplier_id: (b.supplier_id ?? null) as string | null, received_at: b.received_at as string, updated_at: b.updated_at as string,
  };
}

export function toLocalMovement(m: any) {
  return {
    id: m.id as string, product_id: (m.product_id ?? null) as string | null, qty_change: num(m.qty_change), qty_before: num(m.qty_before), qty_after: num(m.qty_after),
    reason: m.reason as string, sub_reason: (m.sub_reason ?? null) as string | null, ref_type: (m.ref_type ?? null) as string | null, ref_id: (m.ref_id ?? null) as string | null,
    uncosted_qty: num(m.uncosted_qty), unknown_cost_qty: num(m.unknown_cost_qty), cost_total: num(m.cost_total), reversed_at: (m.reversed_at ?? null) as string | null,
    note: (m.note ?? null) as string | null, staff_id: (m.staff_id ?? null) as string | null, staff_name: (m.staff?.name ?? null) as string | null,
    created_at: m.created_at as string, updated_at: m.updated_at as string,
  };
}

const BATCH_COLS = "id, product_id, received_qty, remaining_qty, covered_qty, unit_cost, expiry_date, source, source_id, supplier_id, received_at, updated_at";
const windowStart = () => new Date(Date.now() - MOVEMENT_DAYS * 86_400_000).toISOString();
```
Append to `PULL_TABLES` (after `packs`):

```ts
  {
    // The store's category list (menu order, empty categories included). Names are ids.
    name: "categories",
    replace: true,
    async load({ storeId }) {
      return (await categoryList(storeId)).categories;
    },
  },
  {
    // Ids a till invented that were merged into an existing row: the till re-keys its local row.
    name: "id_aliases",
    async load({ storeId, since, after }) {
      let q = supabaseAdmin.from("pos_id_aliases").select("client_id, server_id, entity, created_at").eq("store_id", storeId);
      if (since) q = q.gte("created_at", since);
      if (after) q = q.gt("client_id", after);
      const { data, error } = await q.order("client_id").limit(PULL_PAGE);
      if (error) throw new Error(error.message);
      return (data ?? []).map((a) => ({ id: a.client_id, server_id: a.server_id, entity: a.entity, created_at: a.created_at }));
    },
  },
  {
    // ── Cost tables: owner / manager only, asked for by name, never part of the normal pull. ──
    name: "product_costs",
    restricted: "cost",
    async load({ storeId, since, after }) {
      let q = supabaseAdmin.from("store_products").select("id, cost_price, updated_at").eq("store_id", storeId);
      if (since) {
        // A batch's cost or remaining quantity changes without the product row changing.
        const { data: touched, error: bErr } = await supabaseAdmin.from("pos_stock_batches").select("product_id").eq("store_id", storeId).gte("updated_at", since).limit(5000);
        if (bErr) throw new Error(bErr.message);
        const ids = [...new Set((touched ?? []).map((b) => b.product_id as string))];
        q = ids.length ? q.or(`updated_at.gte.${since},id.in.(${ids.join(",")})`) : q.gte("updated_at", since);
      }
      if (after) q = q.gt("id", after);
      const { data: products, error } = await q.order("id").limit(PULL_PAGE);
      if (error) throw new Error(error.message);
      const ids = (products ?? []).map((p) => p.id as string);
      const { data: sums, error: sErr } = ids.length ? await supabaseAdmin.rpc("pos_product_cost_summary", { p_store: storeId, p_ids: ids }) : { data: [], error: null };
      if (sErr) throw new Error(sErr.message);
      const byId = new Map(((sums ?? []) as any[]).map((s) => [s.product_id as string, s]));
      return (products ?? []).map((p) => toCostRow(p, byId.get(p.id as string)));
    },
  },
  {
    name: "stock_batches",
    restricted: "cost",
    async load({ storeId, since, after }) {
      let q = supabaseAdmin.from("pos_stock_batches").select(BATCH_COLS).eq("store_id", storeId);
      // First pull: every batch still on the shelf, plus the ones received lately.
      q = since ? q.gte("updated_at", since) : q.or(`remaining_qty.gt.0,received_at.gte.${windowStart()}`);
      if (after) q = q.gt("id", after);
      const { data, error } = await q.order("id").limit(PULL_PAGE);
      if (error) throw new Error(error.message);
      return (data ?? []).map(toLocalBatch);
    },
  },
  {
    name: "stock_movements",
    restricted: "cost",
    async load({ storeId, since, after }) {
      let q = supabaseAdmin.from("pos_stock_movements").select("*, staff:pos_staff!staff_id(name)").eq("store_id", storeId);
      q = since ? q.gte("updated_at", since) : q.gte("created_at", windowStart());
      if (after) q = q.gt("id", after);
      const { data, error } = await q.order("id").limit(PULL_PAGE);
      if (error) throw new Error(error.message);
      return (data ?? []).map(toLocalMovement);
    },
  },
```
In `pullChanges`, replace the first line of the body:

```ts
  // The normal pull never carries the restricted tables; they are asked for by name, and only by who may have them.
  const tables = page
    ? PULL_TABLES.filter((t) => t.name === page.table && !t.replace && (!t.restricted || costAccess(ctx.staffRole)))
    : PULL_TABLES.filter((t) => !t.restricted);
```
(the rest is unchanged: the id_aliases table has no `tombstones`.)

- [ ] **Step 4: Run, typecheck, commit**

```bash
npx tsx --test src/lib/pos-sync-pull.test.ts && npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): pull full product fields, categories, aliases and the owner-only cost tables"
```
Expected: 5 pull tests pass (1A's 2, the product test updated, 3 new... the file shows 6 passing in total; check the count the runner prints and make sure none is skipped).

---

## Task A6: "Keep mine" for an edit conflict (SERVER, test first)

**Files:**
- Create: `src/lib/pos-sync-conflicts.ts`, `src/lib/pos-sync-conflicts.test.ts`
- Modify: `src/routes/pos/sync/index.ts`, `src/validators/pos-sync.ts`

- [ ] **Step 1: Failing tests** — `src/lib/pos-sync-conflicts.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mineFromIssue } from "./pos-sync-conflicts";

describe("mineFromIssue", () => {
  it("collects the values the till typed from an edit_conflict item", () => {
    const r = mineFromIssue({ kind: "edit_conflict", resolved_at: null, details: { entity: "product", entity_id: "p1", fields: [{ field: "pos_price", base: 110, mine: 120, theirs: 130 }, { field: "title", base: "a", mine: "b", theirs: "c" }] } });
    assert.deepEqual(r, { ok: true, entity: "product", entityId: "p1", values: { pos_price: 120, title: "b" } });
  });
  it("refuses anything else, and an item already checked", () => {
    assert.equal(mineFromIssue({ kind: "price_differs", resolved_at: null, details: {} }).ok, false);
    assert.equal(mineFromIssue({ kind: "edit_conflict", resolved_at: "x", details: { entity: "product", entity_id: "p1", fields: [] } }).ok, false);
    assert.equal(mineFromIssue({ kind: "edit_conflict", resolved_at: null, details: { entity: "customer", entity_id: "p1", fields: [{ field: "a", mine: 1 }] } }).ok, false);
  });
});
```

- [ ] **Step 2: Run, expect failure; implement** — `src/lib/pos-sync-conflicts.ts`

```ts
// Blink POS offline sync — "Keep mine" on an edit_conflict review item: write the till's values over the server's.
import type { ProductInput } from "../routes/pos/catalog/product-ops";
import { updateProduct } from "../routes/pos/catalog/product-ops";
import { loadProduct } from "../routes/pos/catalog/shared";

export type MineResult = { ok: true; entity: "product" | "supplier"; entityId: string; values: Record<string, unknown> } | { ok: false; error: string };

/** What an open edit_conflict item says the person had typed. */
export function mineFromIssue(issue: { kind: string; resolved_at: string | null; details: Record<string, unknown> | null }): MineResult {
  if (issue.kind !== "edit_conflict") return { ok: false, error: "This item has nothing to keep." };
  if (issue.resolved_at) return { ok: false, error: "This item was already checked." };
  const d = issue.details ?? {};
  const entity = d.entity === "product" || d.entity === "supplier" ? d.entity : null;
  const entityId = typeof d.entity_id === "string" ? d.entity_id : null;
  const fields = Array.isArray(d.fields) ? (d.fields as { field?: string; mine?: unknown }[]) : [];
  if (!entity || !entityId || !fields.length) return { ok: false, error: "This item cannot be applied." };
  return { ok: true, entity, entityId, values: Object.fromEntries(fields.filter((f) => typeof f.field === "string").map((f) => [f.field as string, f.mine])) };
}

/** Applies the till's values to a product through the online update code (so the online price still goes to review). */
export async function keepMineProduct(storeId: string, userId: string, productId: string, values: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> {
  const existing = await loadProduct(storeId, productId);
  if (!existing) return { ok: false, error: "The product no longer exists." };
  const r = await updateProduct({ storeId, userId }, existing, values as ProductInput);
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}
```

- [ ] **Step 3: The route** — `src/validators/pos-sync.ts`: `export const PosSyncKeepMineResponse = z.object({ success: z.boolean() }).openapi("PosSyncKeepMineResponse");`. In `src/routes/pos/sync/index.ts` (import `mineFromIssue`, `keepMineProduct`, `PosSyncKeepMineResponse`), before `export default app;`:

```ts
// ─── POST /pos/sync/issues/{id}/keep-mine — apply the values the till typed over the server's ─────
app.openapi(
  createRoute({
    method: "post",
    path: "/issues/{id}/keep-mine",
    operationId: "posSyncIssueKeepMine",
    tags: ["pos"],
    security: bearer,
    middleware: [requirePosRole("manager")] as const,
    request: { params: IdParam },
    responses: { 200: json(PosSyncKeepMineResponse), 400: errorResponses[400], 401: errorResponses[401], 403: errorResponses[403], 404: errorResponses[404] },
  }),
  async (c) => {
    const { storeId, staff } = getPos(c);
    const { id } = c.req.valid("param");
    const { data: issue } = await supabaseAdmin.from("pos_sync_issues").select("id, kind, details, resolved_at").eq("id", id).eq("store_id", storeId).maybeSingle();
    if (!issue) return c.json({ error: "Not found" }, 404);
    const mine = mineFromIssue(issue as { kind: string; resolved_at: string | null; details: Record<string, unknown> | null });
    if (!mine.ok) return c.json({ error: mine.error }, 400);
    // Suppliers are added in stage 3B.
    const done = mine.entity === "product" ? await keepMineProduct(storeId, c.get("userId"), mine.entityId, mine.values) : { ok: false as const, error: "Not supported yet." };
    if (!done.ok) return c.json({ error: done.error }, 400);
    await supabaseAdmin
      .from("pos_sync_issues")
      .update({ resolved_at: new Date().toISOString(), resolved_by_staff_id: staff?.id ?? null, resolved_by_user_id: c.get("userId") })
      .eq("id", id)
      .is("resolved_at", null);
    return c.json({ success: true }, 200);
  }
);
```

- [ ] **Step 4: Verify and commit**

```bash
npx tsx --test src/lib/pos-sync-conflicts.test.ts && npm run typecheck && npm test && npm run openapi
git add -A && git commit -m "feat(pos-sync): keep-mine for edit conflicts"
```

**Hand-off to the user after Task A6:** apply `20261208120000_pos_offline_stock.sql` to the cloud database and deploy (or run locally) the server before Task A14. Tasks A7–A13 do not need it.


---

## Task A7: Local tables v4, cost helpers, view-model mappers (POS, test first)

**Files:**
- Modify: `src/lib/offline/types.ts`, `src/lib/offline/db.ts`
- Create: `src/lib/offline/costs.ts`, `src/lib/offline/same-value.ts`, `src/lib/offline/inventory-data.ts`, `src/lib/offline/__tests__/{db-v4,costs,same-value,inventory-data}.test.ts`

- [ ] **Step 1: Types** — `src/lib/offline/types.ts`. In `LocalProduct` (1A) add, after `updated_at`:

```ts
  // Stage 3: what the inventory screens edit. Optional: rows pulled before the update lack them until the full re-pull.
  description?: string | null;
  photos?: string[];
  brand?: string;
  pos_price?: number | null;
  online_price?: number;
  blink_price?: number | null;
  production_date?: string | null;
  expiry_date?: string | null;
  is_available?: boolean;
  review_status?: string;
  review_note?: string | null;
  suggested_price?: number | null;
  suggestion_status?: string | null;
  library_product_id?: string | null;
  created_at?: string;
```
In `OutboxOp` add `needs?: string[];` and `/** How to take the local effect back if the server refuses the operation. */ undo?: UndoPlan | null;`. In `WireOp` add `needs?: string[];`. Append:

```ts
import type { StockBatch, StockMovement } from "@/lib/blink/types/inventory";

export interface UndoPlan {
  puts?: { table: string; row: Record<string, unknown> }[];
  deletes?: { table: string; id: string }[];
  patches?: { table: string; id: string; fields: Record<string, unknown> }[];
  /** Give back stock taken locally (positive = add). */
  stock?: { productId: string; delta: number }[];
  /** Give back a supplier balance (3B). */
  balances?: { table: string; id: string; delta: number }[];
  /** Meta keys to forget so the next pull refetches (e.g. "costsCursor"). */
  resetMeta?: string[];
}

export interface LocalCategory {
  id: string;
  name: string;
  product_count: number;
}
/** Owner / manager only (decision 1). `id` = product id. */
export interface LocalProductCost {
  id: string;
  last_cost: number | null;
  avg_cost: number | null;
  value_at_cost: number;
  unknown_qty: number;
  next_expiry: string | null;
  updated_at: string;
}
export type LocalBatch = StockBatch & { product_id: string; updated_at: string };
export type LocalMovement = StockMovement & { product_id: string | null; updated_at: string };
```
(put the `import type` at the top of the file). In `src/lib/blink/types/inventory.ts` add `/** A change still waiting to be sent (offline). */ waiting?: boolean;` to `StockMovement`.

- [ ] **Step 2: Failing tests**

`src/lib/offline/__tests__/db-v4.test.ts`:
```ts
import "fake-indexeddb/auto";

import Dexie from "dexie";
import { describe, expect, it } from "vitest";

import { PosLocalDb, getMeta } from "@/lib/offline/db";

describe("local database v4", () => {
  it("has the stage 3A tables", async () => {
    const db = new PosLocalDb("v4-fresh");
    await db.open();
    expect(["categories", "product_costs", "stock_batches", "stock_movements"].every((t) => db.tables.some((x) => x.name === t))).toBe(true);
  });
  it("forgets the pull cursor when upgrading, so everything is pulled again", async () => {
    const old = new Dexie("blink-pos:v4-old");
    old.version(1).stores({ outbox: "opId, seq, status, [status+seq]", meta: "key", staff: "id", settings: "id" });
    old.version(2).stores({ products: "id, *barcodes", customers: "id", packs: "id", sales: "id, saleDate" });
    await old.open();
    await old.table("meta").put({ key: "cursor", value: "2026-12-06T10:00:00.000Z" });
    old.close();
    const db = new PosLocalDb("v4-old");
    expect(await getMeta(db, "cursor")).toBeUndefined();
  });
});
```
`src/lib/offline/__tests__/same-value.test.ts` — the same cases as the server's `pos-sync-merge.test.ts` `sameValue` block (null = "" = missing; `110` vs `"110.00"`; `2.5004` vs `2.5`; arrays in order; dates by day), importing `sameValue` from `@/lib/offline/same-value`.

`src/lib/offline/__tests__/costs.test.ts`:
```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { canHoldCosts, clearCosts } from "@/lib/offline/costs";
import { PosLocalDb, getMeta, setMeta } from "@/lib/offline/db";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`costs-${++n}`);
});

describe("costs", () => {
  it("only the owner and managers hold costs", () => {
    expect(["owner", "manager", "cashier", "repair", null, undefined].map((r) => canHoldCosts(r))).toEqual([true, true, false, false, false, false]);
  });
  it("clearCosts empties the three cost tables and forgets their cursor, and leaves the rest", async () => {
    await db.product_costs.put({ id: "p1", last_cost: 80, avg_cost: 80, value_at_cost: 80, unknown_qty: 0, next_expiry: null, updated_at: "u" });
    await db.stock_batches.put({ id: "b1", product_id: "p1", updated_at: "u" } as never);
    await db.stock_movements.put({ id: "m1", product_id: "p1", created_at: "c", updated_at: "u" } as never);
    await db.products.put({ id: "p1", title: "Milk", image: "", category: "", barcodes: [], price: 1, stock: 1, min_stock: 0, sale_unit: "each", updated_at: "u" });
    await setMeta(db, "costsCursor", "c");
    await clearCosts(db);
    expect([await db.product_costs.count(), await db.stock_batches.count(), await db.stock_movements.count(), await db.products.count()]).toEqual([0, 0, 0, 1]);
    expect(await getMeta(db, "costsCursor")).toBeUndefined();
  });
});
```
`src/lib/offline/__tests__/inventory-data.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import { inventoryCategories, localToInventoryProduct } from "@/lib/offline/inventory-data";
import type { LocalProduct, LocalProductCost } from "@/lib/offline/types";

const milk: LocalProduct = {
  id: "p1", title: "Milk", image: "m.jpg", category: "Dairy", barcodes: ["111", "222"], price: 110, stock: -2, min_stock: 2, sale_unit: "each", updated_at: "2026-12-06T10:00:00Z",
  pos_price: 110, online_price: 120, blink_price: 120, brand: "Candia", expiry_date: "2026-12-30", review_status: "approved", created_at: "2026-01-01T00:00:00Z",
};
const cost: LocalProductCost = { id: "p1", last_cost: 80, avg_cost: 82.5, value_at_cost: 660, unknown_qty: 3, next_expiry: "2026-12-30", updated_at: "u" };

describe("inventory data", () => {
  it("shows costs and margin to the owner and managers", () => {
    const p = localToInventoryProduct(milk, cost, "store-1", true);
    expect(p).toMatchObject({ id: "p1", name: "Milk", price: 110, onlinePrice: 120, posPrice: 110, costPrice: 80, avgCost: 82.5, lastCost: 80, unknownCostQty: 3, owed: 2, categoryId: "Dairy", userId: "store-1" });
    expect(p.marginPct).toBe(25);
    expect(p.barcodes.map((b) => b.code)).toEqual(["111", "222"]);
    expect(p.nextExpiry?.toISOString().slice(0, 10)).toBe("2026-12-30");
  });
  it("shows no cost at all to anyone else, even if a cost row is somehow there", () => {
    const p = localToInventoryProduct(milk, cost, "store-1", false);
    expect([p.costPrice, p.avgCost, p.lastCost, p.marginPct, p.unknownCostQty, p.nextExpiry]).toEqual([null, null, null, null, 0, null]);
  });
  it("copes with a row pulled before the update (no stage 3 fields yet)", () => {
    const old: LocalProduct = { id: "p2", title: "Rice", image: "", category: "", barcodes: ["9"], price: 200, stock: 1, min_stock: 0, sale_unit: "kg", updated_at: "u" };
    const p = localToInventoryProduct(old, undefined, "s", false);
    expect([p.onlinePrice, p.unit, p.reviewStatus, p.isAvailable]).toEqual([200, "KG", "approved", true]);
  });
  it("lists the stored categories with local counts, plus names only products use", () => {
    const cats = inventoryCategories([{ id: "Dairy", name: "Dairy", product_count: 99 }, { id: "Empty", name: "Empty", product_count: 0 }], [milk, { ...milk, id: "p3", category: "Bakery" }]);
    expect(cats).toEqual([
      { id: "Bakery", name: "Bakery", productCount: 1 },
      { id: "Dairy", name: "Dairy", productCount: 1 },
      { id: "Empty", name: "Empty", productCount: 0 },
    ]);
  });
});
```

- [ ] **Step 3: Run, expect failure** — `npx vitest run src/lib/offline`.

- [ ] **Step 4: Implement**

`src/lib/offline/db.ts` — add the fields and the version (keep every older version untouched):
```ts
  categories!: Table<LocalCategory, string>;
  product_costs!: Table<LocalProductCost, string>;
  stock_batches!: Table<LocalBatch, string>;
  stock_movements!: Table<LocalMovement, string>;
```
```ts
    // Stage 3A: categories and the owner/manager-only cost tables. The upgrade forgets the cursor so
    // the next pull is a full one (rows pulled before this version lack the new product fields).
    this.version(4)
      .stores({
        products: "id, *barcodes, category",
        categories: "id",
        product_costs: "id",
        stock_batches: "id, product_id",
        stock_movements: "id, product_id, created_at",
      })
      .upgrade((tx) => tx.table("meta").delete("cursor"));
```
Meta keys comment: add `costsCursor`. (Add the new types to the import line.)

`src/lib/offline/costs.ts`:
```ts
import type { PosLocalDb } from "@/lib/offline/db";

/** Local tables that hold buy prices and margins. Pulled only for the owner / a manager (decision 1). */
export const COST_TABLES = ["product_costs", "stock_batches", "stock_movements"] as const;
/** The first `after` of a keyset page: every uuid is greater. */
export const ZERO_ID = "00000000-0000-0000-0000-000000000000";

export const canHoldCosts = (posRole: string | null | undefined) => posRole === "owner" || posRole === "manager";

/** A cashier or repair member is acting: take the cost data off this PC. */
export async function clearCosts(db: PosLocalDb): Promise<void> {
  await db.transaction("rw", [db.product_costs, db.stock_batches, db.stock_movements, db.meta], async () => {
    await Promise.all([db.product_costs.clear(), db.stock_batches.clear(), db.stock_movements.clear()]);
    await db.meta.delete("costsCursor");
  });
}
```
`src/lib/offline/same-value.ts` (copy of the server's `sameValue`, `pos-sync-merge.ts`, with the same test cases — keep them in step):
```ts
const nothing = (v: unknown) => v === null || v === undefined || v === "";

/** Equal as the screens see it: null = "" = missing, numbers to 3 decimals, arrays in order, dates by day. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (nothing(a) || nothing(b)) return nothing(a) && nothing(b);
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameValue(x, b[i]));
  }
  if (typeof a === "boolean" || typeof b === "boolean") return a === b;
  const na = typeof a === "number" || /^-?\d+(\.\d+)?$/.test(String(a)) ? Number(a) : NaN;
  const nb = typeof b === "number" || /^-?\d+(\.\d+)?$/.test(String(b)) ? Number(b) : NaN;
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return Math.abs(na - nb) < 0.0005;
  const day = /^\d{4}-\d{2}-\d{2}/;
  if (day.test(String(a)) && day.test(String(b))) return String(a).slice(0, 10) === String(b).slice(0, 10);
  return String(a) === String(b);
}
```
`src/lib/offline/inventory-data.ts` (the stock-detail loader is added in Task A9):
```ts
import { toProduct, type ApiProduct, type Category, type ProductWithCategoryAndBarcodes } from "@/lib/blink/types/catalog";
import { marginPct } from "@/lib/inventory";
import type { LocalCategory, LocalProduct, LocalProductCost } from "@/lib/offline/types";

/**
 * Local product (+ its cost row, owner/manager only) -> the view model the inventory screens already use.
 * `showCost` false hides every cost field whatever is in the local tables.
 */
export function localToInventoryProduct(p: LocalProduct, cost: LocalProductCost | undefined, storeId: string, showCost: boolean): ProductWithCategoryAndBarcodes {
  const last = showCost ? (cost?.last_cost ?? null) : null;
  const avg = showCost ? (cost?.avg_cost ?? null) : null;
  const api: ApiProduct = {
    id: p.id,
    title: p.title,
    description: p.description ?? null,
    image: p.image,
    photos: p.photos ?? (p.image ? [p.image] : []),
    brand: p.brand ?? "",
    category: p.category,
    barcodes: p.barcodes,
    price: p.price,
    pos_price: p.pos_price ?? null,
    online_price: p.online_price ?? p.price,
    cost_price: last,
    stock: p.stock,
    min_stock: p.min_stock,
    sale_unit: p.sale_unit,
    production_date: p.production_date ?? null,
    expiry_date: p.expiry_date ?? null,
    is_available: p.is_available ?? true,
    review_status: (p.review_status ?? "approved") as ApiProduct["review_status"],
    review_note: p.review_note ?? null,
    suggested_price: p.suggested_price ?? null,
    blink_price: p.blink_price ?? null,
    suggestion_status: (p.suggestion_status ?? null) as ApiProduct["suggestion_status"],
    library_product_id: p.library_product_id ?? null,
    avg_cost: avg,
    last_cost: last,
    margin_pct: showCost ? marginPct(p.price, avg ?? last) : null,
    owed: Math.max(0, -p.stock),
    unknown_cost_qty: showCost ? (cost?.unknown_qty ?? 0) : 0,
    next_expiry: showCost ? (cost?.next_expiry ?? null) : null,
    created_at: p.created_at ?? p.updated_at,
    updated_at: p.updated_at,
  };
  return toProduct(api, storeId);
}

/** Stored categories (menu order, empty ones too) with counts from the local products, plus names only products use. */
export function inventoryCategories(stored: LocalCategory[], products: LocalProduct[]): Category[] {
  const counts = new Map<string, number>();
  for (const p of products) if (p.category) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  const names = new Set<string>([...stored.map((c) => c.name), ...counts.keys()]);
  return [...names].sort((a, b) => a.localeCompare(b)).map((name) => ({ id: name, name, productCount: counts.get(name) ?? 0 }));
}
```
(`ApiProduct.unknown_cost_qty` is the field name in `types/catalog.ts`.)

- [ ] **Step 5: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): local categories and cost tables, view-model mappers"
```
(`typecheck` may report `OutboxOp`/`WireOp` builders: fields are optional, so it should be green.)

---

## Task A8: Queue and engine — depends-on, undo, cost step, aliases (POS, test first)

**Files:**
- Create: `src/lib/offline/op-links.ts`, `src/lib/offline/op-revert.ts`, `src/lib/offline/pull-apply.ts`, tests `__tests__/{op-links,op-revert,pull-apply,engine-stock}.test.ts`
- Modify: `src/lib/offline/outbox.ts`, `src/lib/offline/engine.ts`, `src/context/sync-context.tsx`

- [ ] **Step 1: Failing tests**

`__tests__/op-links.test.ts`:
```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { opCreates, opMovements, opRefs } from "@/lib/offline/op-links";
import { enqueue } from "@/lib/offline/outbox";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`links-${++n}`);
});

describe("op links", () => {
  it("knows what an operation creates and references", () => {
    expect(opCreates("product.create", { product_id: "p1" })).toEqual(["p1"]);
    expect(opRefs("stock.adjust", { product_id: "p1" })).toEqual(["p1"]);
    expect(opCreates("sale.create", {})).toEqual([]);
    expect(opRefs("unknown.kind", {})).toEqual([]);
  });
  it("describes the stock movement a waiting adjustment will make", () => {
    expect(opMovements("stock.adjust", { product_id: "p1", direction: "out", qty: 2, sub_reason: "lost", note: "x" }, "p1")).toEqual([{ qty: -2, reason: "adjustment_out", sub_reason: "lost", note: "x" }]);
    expect(opMovements("stock.adjust", { product_id: "p1", direction: "in", qty: 2, sub_reason: "found" }, "p2")).toEqual([]);
  });
  it("an operation that uses a product made offline depends on the operation that makes it", async () => {
    const make = await enqueue(db, { kind: "product.create", payload: { product_id: "p1" } });
    const use = await enqueue(db, { kind: "stock.adjust", payload: { product_id: "p1", direction: "in", qty: 1, sub_reason: "found" } });
    const other = await enqueue(db, { kind: "stock.adjust", payload: { product_id: "p9", direction: "in", qty: 1, sub_reason: "found" } });
    expect(use.needs).toEqual([make.opId]);
    expect(other.needs).toEqual([]);
  });
  it("stops depending once the earlier operation is settled", async () => {
    const make = await enqueue(db, { kind: "product.create", payload: { product_id: "p1" } });
    await db.outbox.update(make.opId, { status: "applied" });
    expect((await enqueue(db, { kind: "product.update", payload: { product_id: "p1" } })).needs).toEqual([]);
  });
});
```
`__tests__/op-revert.test.ts`:
```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, getMeta, setMeta } from "@/lib/offline/db";
import { revertOps } from "@/lib/offline/op-revert";
import { enqueue } from "@/lib/offline/outbox";
import type { UndoPlan } from "@/lib/offline/types";

let n = 0;
let db: PosLocalDb;
const product = { id: "p1", title: "Milk", image: "", category: "", barcodes: ["1"], price: 1, stock: 10, min_stock: 0, sale_unit: "each", updated_at: "u" };
beforeEach(() => {
  db = new PosLocalDb(`revert-${++n}`);
});
const queue = (undo: UndoPlan) => enqueue(db, { kind: "x", payload: {}, undo });

describe("revertOps", () => {
  it("takes a created row back, puts a deleted row back, restores fields and stock, and forgets meta", async () => {
    await db.products.bulkPut([{ ...product, id: "new" }, { ...product, title: "Edited" }]);
    await setMeta(db, "costsCursor", "c");
    const a = await queue({ deletes: [{ table: "products", id: "new" }] });
    const b = await queue({ patches: [{ table: "products", id: "p1", fields: { title: "Milk" } }], stock: [{ productId: "p1", delta: 3 }] });
    const c = await queue({ puts: [{ table: "products", row: { ...product, id: "gone" } }], resetMeta: ["costsCursor"] });
    await revertOps(db, [a.opId, b.opId, c.opId]);
    expect(await db.products.get("new")).toBeUndefined();
    expect(await db.products.get("p1")).toMatchObject({ title: "Milk", stock: 13 });
    expect(await db.products.get("gone")).toBeTruthy();
    expect(await getMeta(db, "costsCursor")).toBeUndefined();
  });
  it("reverts only once", async () => {
    const op = await queue({ stock: [{ productId: "p1", delta: 3 }] });
    await db.products.put(product);
    await revertOps(db, [op.opId]);
    await revertOps(db, [op.opId]);
    expect((await db.products.get("p1"))?.stock).toBe(13);
  });
  it("ignores an operation without an undo plan", async () => {
    const op = await enqueue(db, { kind: "x", payload: {} });
    await expect(revertOps(db, [op.opId, "missing"])).resolves.toBeUndefined();
  });
});
```
`__tests__/pull-apply.test.ts`:
```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { enqueue } from "@/lib/offline/outbox";
import { applyAliases, dropProductData, hasPendingKind, heldIds } from "@/lib/offline/pull-apply";

let n = 0;
let db: PosLocalDb;
const product = { id: "C", title: "Milk", image: "", category: "", barcodes: ["1"], price: 1, stock: 1, min_stock: 0, sale_unit: "each", updated_at: "u" };
beforeEach(() => {
  db = new PosLocalDb(`apply-${++n}`);
});

describe("pull apply", () => {
  it("holds the ids that waiting operations created or changed", async () => {
    await enqueue(db, { kind: "product.create", payload: { product_id: "p1" } });
    await enqueue(db, { kind: "stock.adjust", payload: { product_id: "p2", direction: "in", qty: 1, sub_reason: "found" } });
    expect([...(await heldIds(db))].sort()).toEqual(["p1", "p2"]);
    expect(await hasPendingKind(db, "product.")).toBe(true);
    expect(await hasPendingKind(db, "category.")).toBe(false);
  });
  it("re-keys a product merged into an existing one, and does nothing for a row it does not have", async () => {
    await db.products.put(product);
    await applyAliases(db, [{ id: "C", server_id: "S", entity: "product" }, { id: "nope", server_id: "S", entity: "product" }]);
    expect((await db.products.toArray()).map((p) => p.id)).toEqual(["S"]);
  });
  it("keeps the server's row when both exist", async () => {
    await db.products.bulkPut([product, { ...product, id: "S", title: "Server milk" }]);
    await applyAliases(db, [{ id: "C", server_id: "S", entity: "product" }]);
    expect((await db.products.toArray()).map((p) => [p.id, p.title])).toEqual([["S", "Server milk"]]);
  });
  it("drops the cost data of deleted products", async () => {
    await db.product_costs.put({ id: "p1" } as never);
    await db.stock_batches.put({ id: "b", product_id: "p1" } as never);
    await db.stock_movements.put({ id: "m", product_id: "p1", created_at: "c" } as never);
    await dropProductData(db, ["p1"]);
    expect([await db.product_costs.count(), await db.stock_batches.count(), await db.stock_movements.count()]).toEqual([0, 0, 0]);
  });
});
```
`__tests__/engine-stock.test.ts`:
```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, getMeta } from "@/lib/offline/db";
import { SyncEngine } from "@/lib/offline/engine";
import { enqueue } from "@/lib/offline/outbox";
import type { SyncTransport } from "@/lib/offline/transport";
import type { PullResponse, PushBody } from "@/lib/offline/types";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`engine-stock-${++n}`);
});

const empty = (cursor = "c1"): PullResponse => ({ server_now: "n", cursor, tables: {} });
function fake(over: Partial<SyncTransport> = {}) {
  const pushed: PushBody[] = [];
  const pulls: [string | null, { table: string; after: string } | undefined][] = [];
  const t: SyncTransport = {
    beat: async () => ({ server_now: "n", limits: { warn_h: 12, block_h: 72 }, device: { id: "d", code: 1, name: "T", retired: false } }),
    push: async (b) => {
      pushed.push(b);
      return { server_now: "n", results: b.ops.map((o) => ({ op_id: o.op_id, status: "applied" as const, duplicate: false })) };
    },
    pull: async (cursor, page) => {
      pulls.push([cursor, page]);
      return empty();
    },
    ...over,
  };
  return { t, pushed, pulls };
}

describe("engine, stage 3", () => {
  it("sends what each operation needs", async () => {
    const make = await enqueue(db, { kind: "product.create", payload: { product_id: "p1" } });
    await enqueue(db, { kind: "stock.adjust", payload: { product_id: "p1", direction: "in", qty: 1, sub_reason: "found" } });
    const f = fake();
    await new SyncEngine(db, f.t).syncOnce();
    expect(f.pushed[0].ops.map((o) => o.needs)).toEqual([[], [make.opId]]);
  });
  it("takes the local effect of a refused operation back", async () => {
    await db.products.put({ id: "p1", title: "Milk", image: "", category: "", barcodes: ["1"], price: 1, stock: 10, min_stock: 0, sale_unit: "each", updated_at: "u" });
    await enqueue(db, { kind: "stock.adjust", payload: { product_id: "p1" }, undo: { stock: [{ productId: "p1", delta: -3 }] } });
    const f = fake({ push: async (b) => ({ server_now: "n", results: b.ops.map((o) => ({ op_id: o.op_id, status: "rejected" as const, duplicate: false, code: "product_not_found" })) }) });
    await new SyncEngine(db, f.t).syncOnce();
    expect((await db.products.get("p1"))?.stock).toBe(7);
  });
  it("asks for the cost tables only while an owner or manager is acting, and keeps their own cursor", async () => {
    const f = fake();
    await new SyncEngine(db, f.t, { canHoldCosts: () => false }).syncOnce();
    expect(f.pulls.every(([, page]) => !page)).toBe(true);
    const g = fake();
    await new SyncEngine(db, g.t, { canHoldCosts: () => true }).syncOnce();
    expect(g.pulls.filter(([, page]) => page).map(([, page]) => page!.table)).toEqual(["product_costs", "stock_batches", "stock_movements"]);
    expect(await getMeta(db, "costsCursor")).toBe("c1");
  });
  it("does not let a pull overwrite a product a waiting operation is changing", async () => {
    await db.products.put({ id: "p1", title: "Mine", image: "", category: "", barcodes: ["1"], price: 1, stock: 1, min_stock: 0, sale_unit: "each", updated_at: "u" });
    await enqueue(db, { kind: "product.update", payload: { product_id: "p1" } });
    const f = fake({
      push: async () => ({ server_now: "n", results: [] }), // the server did not answer: the operation stays waiting
      pull: async () => ({ ...empty(), tables: { products: { rows: [{ id: "p1", title: "Theirs" }], deleted: [], next: null, replace: false } } }),
    });
    await new SyncEngine(db, f.t).syncOnce();
    expect((await db.products.get("p1"))?.title).toBe("Mine");
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline`.

- [ ] **Step 3: Implement**

`src/lib/offline/op-links.ts` (3B adds its kinds to the same object):
```ts
/**
 * What each operation kind touches, so the queue can order and undo it:
 *  creates  ids it brings into existence (others may depend on them)
 *  refs     ids it needs to exist / changes (it depends on whoever creates them; the pull leaves them alone while waiting)
 *  movements  the stock movements it will make for a product (shown as "waiting" in the stock history)
 * Shared with Stage 2: add your kinds here.
 */
export interface OpLink {
  creates?: (payload: any) => string[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  refs?: (payload: any) => string[]; // eslint-disable-line @typescript-eslint/no-explicit-any
  movements?: (payload: any, productId: string) => { qty: number; reason: string; sub_reason: string | null; note: string | null }[]; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const one = (v: unknown): string[] => (typeof v === "string" ? [v] : []);

export const OP_LINKS: Record<string, OpLink> = {
  "product.create": { creates: (p) => one(p.product_id) },
  "product.update": { refs: (p) => one(p.product_id) },
  "product.delete": { refs: (p) => one(p.product_id) },
  "stock.adjust": {
    refs: (p) => one(p.product_id),
    movements: (p, productId) =>
      p.product_id === productId
        ? [{ qty: p.direction === "in" ? p.qty : -p.qty, reason: p.direction === "in" ? "adjustment_in" : "adjustment_out", sub_reason: p.sub_reason ?? null, note: p.note ?? null }]
        : [],
  },
};

export const opCreates = (kind: string, payload: unknown): string[] => OP_LINKS[kind]?.creates?.(payload) ?? [];
export const opRefs = (kind: string, payload: unknown): string[] => OP_LINKS[kind]?.refs?.(payload) ?? [];
export const opMovements = (kind: string, payload: unknown, productId: string) => OP_LINKS[kind]?.movements?.(payload, productId) ?? [];
```
`src/lib/offline/op-revert.ts`:
```ts
import type { Table } from "dexie";

import { type PosLocalDb } from "@/lib/offline/db";

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tableOf = (db: PosLocalDb, name: string): Table<any, string> | undefined => (db as unknown as Record<string, Table<any, string> | undefined>)[name];

/**
 * The server refused these operations: undo what they did on this PC, newest first, once each.
 * (The refusal itself is listed for the owner by the server.)
 */
export async function revertOps(db: PosLocalDb, opIds: string[]): Promise<void> {
  if (!opIds.length) return;
  await db.transaction("rw", db.tables, async () => {
    const ops = (await Promise.all(opIds.map((id) => db.outbox.get(id)))).filter((o) => o?.undo).sort((a, b) => b!.seq - a!.seq);
    for (const op of ops) {
      const plan = op!.undo!;
      for (const d of plan.deletes ?? []) await tableOf(db, d.table)?.delete(d.id);
      for (const p of plan.puts ?? []) await tableOf(db, p.table)?.put(p.row);
      for (const p of plan.patches ?? []) await tableOf(db, p.table)?.update(p.id, p.fields);
      for (const s of plan.stock ?? []) {
        const row = await db.products.get(s.productId);
        if (row) await db.products.update(row.id, { stock: round3(row.stock + s.delta) });
      }
      for (const b of plan.balances ?? []) {
        const t = tableOf(db, b.table);
        const row = await t?.get(b.id);
        if (t && row) await t.update(b.id, { balance: round2(Number(row.balance ?? 0) + b.delta) });
      }
      for (const key of plan.resetMeta ?? []) await db.meta.delete(key);
      await db.outbox.update(op!.opId, { undo: null });
    }
  });
}
```
`src/lib/offline/pull-apply.ts`:
```ts
import type { PosLocalDb } from "@/lib/offline/db";
import { opCreates, opRefs } from "@/lib/offline/op-links";

/** Tables whose pulled rows must not overwrite a row a waiting operation is changing. */
export const PROTECTED_TABLES = new Set(["products", "product_costs"]);

/** Ids created or changed by operations that have not been answered yet. */
export async function heldIds(db: PosLocalDb): Promise<Set<string>> {
  const held = new Set<string>();
  for (const op of await db.outbox.where("status").equals("pending").toArray()) {
    for (const id of [...opCreates(op.kind, op.payload), ...opRefs(op.kind, op.payload)]) held.add(id);
  }
  return held;
}

export async function hasPendingKind(db: PosLocalDb, prefix: string): Promise<boolean> {
  return (await db.outbox.where("status").equals("pending").filter((o) => o.kind.startsWith(prefix)).count()) > 0;
}

export interface AliasRow {
  /** The id the till invented. */
  id: string;
  server_id: string;
  entity: string;
}

/** A row the till created was merged into an existing one: keep one local row, under the real id. */
export async function applyAliases(db: PosLocalDb, rows: AliasRow[]): Promise<void> {
  for (const a of rows) {
    const table = a.entity === "product" ? db.products : a.entity === "supplier" ? (db as unknown as { suppliers?: typeof db.products }).suppliers : undefined;
    const local = table ? await table.get(a.id) : undefined;
    if (!table || !local) continue;
    if (!(await table.get(a.server_id))) await table.put({ ...local, id: a.server_id });
    await table.delete(a.id);
  }
}

/** Products were deleted: their cost data goes with them. */
export async function dropProductData(db: PosLocalDb, ids: string[]): Promise<void> {
  await db.product_costs.bulkDelete(ids);
  await db.stock_batches.where("product_id").anyOf(ids).delete();
  await db.stock_movements.where("product_id").anyOf(ids).delete();
}
```
`src/lib/offline/outbox.ts` — add `import type { UndoPlan } from "@/lib/offline/types";` and `import { opCreates, opRefs } from "@/lib/offline/op-links";`. In `EnqueueInput` add `/** How to take the local effect back if the server refuses it (see op-revert.ts). */ undo?: UndoPlan;`. In `enqueue`, directly after `await setMeta(db, "seq", seq);` add:

```ts
    // Depends on whoever is still waiting to create the ids this operation uses.
    const refs = opRefs(input.kind, input.payload);
    const needs = refs.length
      ? (await db.outbox.where("status").equals("pending").toArray()).filter((o) => opCreates(o.kind, o.payload).some((id) => refs.includes(id))).map((o) => o.opId)
      : [];
```
and in the `op` object after `staffId: input.staffId ?? null,` add `needs, undo: input.undo ?? null,`.

`src/lib/offline/engine.ts` — (a) imports: `import { COST_TABLES, ZERO_ID } from "@/lib/offline/costs";`, `import { revertOps } from "@/lib/offline/op-revert";`, `import { applyAliases, dropProductData, hasPendingKind, heldIds, PROTECTED_TABLES, type AliasRow } from "@/lib/offline/pull-apply";`. (b) `pullTables` (1A: `staff, settings, products, customers, packs`) gains `categories: db.categories, product_costs: db.product_costs, stock_batches: db.stock_batches, stock_movements: db.stock_movements,`. (c) constructor `opts` becomes `{ now?: () => Date; appVersion?: string; canHoldCosts?: () => boolean }`. (d) In the push mapping, after `staff_id: o.staffId ?? null` add `, needs: o.needs ?? []`. (e) Directly after `const settled = await applyResults(this.db, res.results, () => this.now());` add:
```ts
        await revertOps(this.db, res.results.filter((r) => r.status === "rejected").map((r) => r.op_id));
```
(f) After `await setMeta(this.db, "cursor", first.cursor);` add:
```ts
      if (this.opts.canHoldCosts?.()) await this.pullCosts();
```
(g) Replace `applyTables` (1A version) with:
```ts
  private async applyTables(res: PullResponse): Promise<void> {
    const tables = pullTables(this.db);
    const held = await heldIds(this.db);
    const waitingCategories = await hasPendingKind(this.db, "category.");
    await this.db.transaction("rw", this.db.tables, async () => {
      for (const [name, change] of Object.entries(res.tables)) {
        if (name === "id_aliases") {
          await applyAliases(this.db, change.rows as unknown as AliasRow[]);
          continue;
        }
        const table = tables[name];
        if (!table) continue;
        // A category change is still waiting: do not replace the list under it.
        if (name === "categories" && waitingCategories) continue;
        if (change.replace) await table.clear();
        const rows = PROTECTED_TABLES.has(name) ? change.rows.filter((r) => !held.has(String(r.id))) : change.rows;
        if (rows.length) await table.bulkPut(rows);
        if (change.deleted.length) {
          await table.bulkDelete(change.deleted);
          if (name === "products") await dropProductData(this.db, change.deleted);
        }
      }
    });
  }

  /** Owner / manager only: the cost tables are asked for by name, with their own cursor. */
  private async pullCosts(): Promise<void> {
    const since = (await getMeta<string>(this.db, "costsCursor")) ?? null;
    let next: string | null = null;
    for (const name of COST_TABLES) {
      let after: string | null = ZERO_ID;
      while (after) {
        const res = await this.transport.pull(since, { table: name, after });
        next ??= res.cursor;
        await this.applyTables(res);
        after = res.tables[name]?.next ?? null;
      }
    }
    if (next) await setMeta(this.db, "costsCursor", next);
  }
```
`src/context/sync-context.tsx` (the file as it stands): import `canHoldCosts, clearCosts` from `@/lib/offline/costs`. Above the effect that creates the engine add
```tsx
  // Cost data (buy prices, batches) lives on this PC only while an owner or a manager is acting.
  const costsAllowed = useRef(false);
  costsAllowed.current = canHoldCosts(user?.posRole);
```
change `new SyncEngine(local, httpTransport())` to `new SyncEngine(local, httpTransport(), { canHoldCosts: () => costsAllowed.current })`, and after that effect add
```tsx
  // A cashier or repair member took over (online unlock or the offline PIN of 1C): take the costs off this PC now.
  useEffect(() => {
    if (db && user && !canHoldCosts(user.posRole)) void clearCosts(db);
  }, [db, user, user?.posRole]);
```
(`user.posRole` already reflects the acting staff after 1C Task 4.)

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint
git add -A && git commit -m "feat(offline): depends-on, undo, cost step, aliases and held rows in the queue and engine"
```

---

## Task A9: Local writers and the local stock detail (POS, test first)

**Files:**
- Create: `src/lib/offline/catalog-ops.ts`, `src/lib/offline/save-failure.ts`, tests `__tests__/{catalog-ops,save-failure}.test.ts`
- Modify: `src/lib/offline/inventory-data.ts` (+ its test), `src/lib/blink/types/inventory.ts` already done in A7

- [ ] **Step 1: Failing tests** — `src/lib/offline/__tests__/catalog-ops.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import {
  adjustStockLocal, createProductLocal, deleteCategoryLocal, deleteProductsLocal, saveCategoryLocal, updateProductLocal, type ProductForm,
} from "@/lib/offline/catalog-ops";
import { PosLocalDb } from "@/lib/offline/db";
import { revertOps } from "@/lib/offline/op-revert";
import { pendingOps } from "@/lib/offline/outbox";

let n = 0;
let db: PosLocalDb;
const who = { staffId: null as string | null, role: "owner" as string | null };
const now = () => new Date("2026-12-06T10:00:00.000Z");
const form = (over: Partial<ProductForm> = {}): ProductForm => ({
  name: "Milk", barcodes: ["111"], price: 110, onlinePrice: 120, costPrice: 80, stock: 5, minStock: 2, category: "Dairy", unit: "EACH", image: "", productionDate: null, expiryDate: null, ...over,
});
beforeEach(async () => {
  db = new PosLocalDb(`catalog-${++n}`);
  await db.products.put({
    id: "p1", title: "Milk", image: "", category: "Dairy", barcodes: ["111"], price: 110, stock: 8, min_stock: 2, sale_unit: "each", updated_at: "u",
    pos_price: null, online_price: 110, brand: "", description: null, is_available: true,
  });
  await db.categories.put({ id: "Dairy", name: "Dairy", product_count: 1 });
});

describe("createProductLocal", () => {
  it("saves the product and queues product.create under the same id, with the opening cost for managers", async () => {
    const r = await createProductLocal(db, form({ name: "Rice", barcodes: ["999"] }), who, now);
    expect(r.success).toBe(true);
    const id = (r as { id: string }).id;
    expect(await db.products.get(id)).toMatchObject({ title: "Rice", price: 110, stock: 5, review_status: "pending", online_price: 120 });
    expect(await db.product_costs.get(id)).toMatchObject({ last_cost: 80 });
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "product.create", payload: { product_id: id, title: "Rice", barcodes: ["999"], pos_price: 110, online_price: 120, cost_price: 80, stock: 5, sale_unit: "each" } });
  });
  it("refuses a barcode this PC already has, and a role that may not write the catalog", async () => {
    expect(await createProductLocal(db, form(), who, now)).toMatchObject({ success: false, code: "barcode_taken", field: "barcodes" });
    expect(await createProductLocal(db, form({ barcodes: ["5"] }), { staffId: "s", role: "cashier" }, now)).toMatchObject({ success: false, code: "forbidden" });
    expect(await pendingOps(db)).toEqual([]);
  });
  it("a refused create is taken back", async () => {
    const r = (await createProductLocal(db, form({ barcodes: ["777"] }), who, now)) as { id: string };
    const [op] = await pendingOps(db);
    await revertOps(db, [op.opId]);
    expect(await db.products.get(r.id)).toBeUndefined();
    expect(await db.product_costs.get(r.id)).toBeUndefined();
  });
});

describe("updateProductLocal", () => {
  it("queues only the fields that changed, with what the till saw", async () => {
    const r = await updateProductLocal(db, "p1", form({ name: "Whole milk", price: 120, onlinePrice: 110, stock: undefined }), who, now);
    expect(r.success).toBe(true);
    const [op] = await pendingOps(db);
    expect(op.payload).toEqual({ product_id: "p1", base: { title: "Milk", pos_price: null }, changes: { title: "Whole milk", pos_price: 120 } });
    expect(await db.products.get("p1")).toMatchObject({ title: "Whole milk", price: 120, pos_price: 120 });
  });
  it("shows a changed online price as a waiting suggestion, not as the price", async () => {
    await updateProductLocal(db, "p1", form({ onlinePrice: 130, price: 110 }), who, now);
    expect(await db.products.get("p1")).toMatchObject({ online_price: 110, suggested_price: 130, suggestion_status: "pending" });
  });
  it("queues nothing when nothing changed, and takes an edit back", async () => {
    expect(await updateProductLocal(db, "p1", form({ onlinePrice: 110 }), who, now)).toMatchObject({ success: true });
    expect(await pendingOps(db)).toEqual([]);
    await updateProductLocal(db, "p1", form({ name: "X", onlinePrice: 110 }), who, now);
    const [op] = await pendingOps(db);
    await revertOps(db, [op.opId]);
    expect((await db.products.get("p1"))?.title).toBe("Milk");
  });
  it("refuses a product that is not here, and a barcode used by another product", async () => {
    expect(await updateProductLocal(db, "zzz", form(), who, now)).toMatchObject({ success: false, code: "product_not_found" });
    await db.products.put({ id: "p2", title: "Rice", image: "", category: "", barcodes: ["999"], price: 1, stock: 1, min_stock: 0, sale_unit: "each", updated_at: "u" });
    expect(await updateProductLocal(db, "p1", form({ barcodes: ["111", "999"], onlinePrice: 110 }), who, now)).toMatchObject({ success: false, code: "barcode_taken" });
  });
});

describe("deleteProductsLocal", () => {
  it("queues one delete per product with the fields the till knew, and removes them and their cost data here", async () => {
    await db.product_costs.put({ id: "p1", last_cost: 1, avg_cost: 1, value_at_cost: 1, unknown_qty: 0, next_expiry: null, updated_at: "u" });
    const r = await deleteProductsLocal(db, ["p1"], who, now);
    expect(r).toEqual({ success: true, count: 1 });
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "product.delete", payload: { product_id: "p1", base: { title: "Milk", category: "Dairy", barcodes: ["111"] } } });
    expect([await db.products.count(), await db.product_costs.count()]).toEqual([0, 0]);
    await revertOps(db, [op.opId]);
    expect((await db.products.get("p1"))?.title).toBe("Milk");
  });
});

describe("adjustStockLocal", () => {
  it("moves stock by a difference and queues exactly that", async () => {
    const r = await adjustStockLocal(db, "p1", { direction: "out", qty: 2.5, sub_reason: "damaged", note: "dropped" }, who, now);
    expect(r).toEqual({ data: { stock: 5.5 } });
    expect(await db.products.get("p1")).toMatchObject({ stock: 5.5 });
    const [op] = await pendingOps(db);
    expect(op.payload).toEqual({ product_id: "p1", direction: "out", qty: 2.5, sub_reason: "damaged", note: "dropped" });
    await revertOps(db, [op.opId]);
    expect((await db.products.get("p1"))?.stock).toBe(8);
  });
  it("refuses a cashier", async () => {
    expect(await adjustStockLocal(db, "p1", { direction: "in", qty: 1, sub_reason: "found" }, { staffId: "s", role: "cashier" }, now)).toMatchObject({ error: "forbidden" });
  });
});

describe("categories", () => {
  it("adds, refuses a name already used (any case), renames with the products, and deletes", async () => {
    expect(await saveCategoryLocal(db, { name: "dairy" }, who, now)).toMatchObject({ success: false, code: "name_taken", field: "name" });
    expect(await saveCategoryLocal(db, { name: "Bakery" }, who, now)).toMatchObject({ success: true });
    expect(await saveCategoryLocal(db, { name: "Milk products", renameFrom: "Dairy" }, who, now)).toMatchObject({ success: true });
    expect((await db.products.get("p1"))?.category).toBe("Milk products");
    expect((await db.categories.toArray()).map((c) => c.name).sort()).toEqual(["Bakery", "Milk products"]);
    expect(await deleteCategoryLocal(db, "Milk products", who, now)).toMatchObject({ success: true });
    expect((await db.products.get("p1"))?.category).toBe("");
    expect((await pendingOps(db)).map((o) => o.kind)).toEqual(["category.save", "category.save", "category.delete"]);
  });
});
```
`__tests__/save-failure.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import { saveFailure } from "@/lib/offline/save-failure";

const t = (k: string, v?: Record<string, unknown>) => `${k}${v?.title ? `:${v.title}` : ""}`;

describe("saveFailure", () => {
  it("maps a code to the field the form shows it on, or to a message", () => {
    expect(saveFailure({ success: false, code: "barcode_taken", field: "barcodes", detail: "Rice" }, t)).toEqual({ errors: { barcodes: ["inventory.local.err.barcode_taken:Rice"] } });
    expect(saveFailure({ success: false, code: "name_taken", field: "name" }, t)).toEqual({ errors: { name: ["inventory.local.err.name_taken"] } });
    expect(saveFailure({ success: false, code: "forbidden" }, t)).toEqual({ message: "inventory.local.err.forbidden" });
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline/__tests__/catalog-ops.test.ts`.

- [ ] **Step 3: Implement** — `src/lib/offline/save-failure.ts`

```ts
import type { SaveFailure } from "@/lib/offline/catalog-ops";

/** A failed local save as the forms read it: `{ errors: {field: [text]} }` or `{ message }` (same shape the server actions had). */
export function saveFailure(r: SaveFailure, t: (key: string, vars?: Record<string, unknown>) => string): { errors?: Record<string, string[]>; message?: string } {
  const text = t(`inventory.local.err.${r.code}`, { title: r.detail });
  return r.field ? { errors: { [r.field]: [text] } } : { message: text };
}
```
`src/lib/offline/catalog-ops.ts`

```ts
import type { PosLocalDb } from "@/lib/offline/db";
import { enqueue } from "@/lib/offline/outbox";
import { sameValue } from "@/lib/offline/same-value";
import type { LocalProduct, UndoPlan } from "@/lib/offline/types";

/** Product, category and stock writes: save on this PC and queue, in ONE transaction (the till's `recordSale` pattern). */
export interface Who {
  /** The staff member acting (null = the owner). */
  staffId: string | null;
  /** "owner" | "manager" | "cashier" | "repair". */
  role: string | null;
}
export interface SaveFailure {
  success: false;
  code: "barcode_taken" | "name_taken" | "forbidden" | "product_not_found" | "category_not_found";
  field?: string;
  detail?: string;
}
export type SaveResult = { success: true; id: string } | SaveFailure;

/** What the product form edits (`ProductFormValues` after the form's own validation). */
export interface ProductForm {
  name: string;
  barcodes: string[];
  /** Till price. */
  price: number;
  onlinePrice?: number;
  /** Opening buy price: create only. */
  costPrice?: number | null;
  /** Opening stock: create only. */
  stock?: number;
  minStock: number;
  /** Category name, "" = none. */
  category: string;
  /** EACH, KG, … */
  unit: string;
  image: string;
  productionDate: string | null;
  expiryDate: string | null;
}

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const canWrite = (who: Who) => who.role === "owner" || who.role === "manager";
const forbidden: SaveFailure = { success: false, code: "forbidden" };
const clean = (codes: string[]) => [...new Set(codes.map((c) => c.trim()).filter(Boolean))];

async function barcodeOwner(db: PosLocalDb, codes: string[], exceptId?: string): Promise<LocalProduct | undefined> {
  return (await db.products.where("barcodes").anyOf(codes).toArray()).find((p) => p.id !== exceptId);
}

export async function createProductLocal(db: PosLocalDb, form: ProductForm, who: Who, now: () => Date = () => new Date()): Promise<SaveResult> {
  if (!canWrite(who)) return forbidden;
  const barcodes = clean(form.barcodes);
  return db.transaction("rw", db.tables, async () => {
    const taken = await barcodeOwner(db, barcodes);
    if (taken) return { success: false, code: "barcode_taken", field: "barcodes", detail: taken.title } as const;
    const id = crypto.randomUUID();
    const iso = now().toISOString();
    const online = form.onlinePrice && form.onlinePrice > 0 ? form.onlinePrice : form.price;
    const cost = form.costPrice && form.costPrice > 0 ? form.costPrice : null;
    const stock = form.stock ?? 0;
    const unit = form.unit.toLowerCase();
    const row: LocalProduct = {
      id, title: form.name.trim(), image: form.image, category: form.category, barcodes, price: form.price, stock, min_stock: form.minStock, sale_unit: unit, updated_at: iso,
      description: null, photos: form.image ? [form.image] : [], brand: "", pos_price: form.price, online_price: online, blink_price: online,
      production_date: form.productionDate, expiry_date: form.expiryDate, is_available: true, review_status: "pending", review_note: null,
      suggested_price: null, suggestion_status: null, library_product_id: null, created_at: iso,
    };
    const payload = {
      product_id: id, title: row.title, barcodes, pos_price: form.price, online_price: online, ...(cost ? { cost_price: cost } : {}), stock, min_stock: form.minStock,
      category: form.category, sale_unit: unit, image: form.image, production_date: form.productionDate, expiry_date: form.expiryDate,
    };
    const undo: UndoPlan = { deletes: [{ table: "products", id }, { table: "product_costs", id }] };
    await enqueue(
      db,
      {
        kind: "product.create", payload, staffId: who.staffId, undo,
        apply: async () => {
          await db.products.put(row);
          if (cost) await db.product_costs.put({ id, last_cost: cost, avg_cost: cost, value_at_cost: round3(cost * stock), unknown_qty: 0, next_expiry: form.expiryDate, updated_at: iso });
          if (form.category && !(await db.categories.get(form.category))) await db.categories.put({ id: form.category, name: form.category, product_count: 0 });
        },
      },
      now
    );
    return { success: true, id } as const;
  });
}

export async function updateProductLocal(db: PosLocalDb, productId: string, form: ProductForm, who: Who, now: () => Date = () => new Date()): Promise<SaveResult> {
  if (!canWrite(who)) return forbidden;
  return db.transaction("rw", db.tables, async () => {
    const row = await db.products.get(productId);
    if (!row) return { success: false, code: "product_not_found" } as const;
    const barcodes = clean(form.barcodes);
    const taken = await barcodeOwner(db, barcodes, productId);
    if (taken) return { success: false, code: "barcode_taken", field: "barcodes", detail: taken.title } as const;

    const online = row.online_price ?? row.price;
    const changes: Record<string, unknown> = {};
    const base: Record<string, unknown> = {};
    const diff = (field: string, next: unknown, current: unknown, baseValue: unknown = current) => {
      if (sameValue(next, current)) return;
      changes[field] = next;
      base[field] = baseValue ?? null;
    };
    diff("title", form.name.trim(), row.title);
    diff("barcodes", barcodes, row.barcodes);
    // The form shows the till price (pos_price, else the online price): only a real change becomes pos_price.
    diff("pos_price", form.price, row.price, row.pos_price ?? null);
    if (form.onlinePrice && form.onlinePrice > 0) diff("online_price", form.onlinePrice, online);
    diff("min_stock", form.minStock, row.min_stock);
    diff("category", form.category, row.category);
    diff("sale_unit", form.unit.toLowerCase(), row.sale_unit);
    diff("image", form.image, row.image);
    diff("production_date", form.productionDate, row.production_date ?? null);
    diff("expiry_date", form.expiryDate, row.expiry_date ?? null);
    if (!Object.keys(changes).length) return { success: true, id: productId } as const;

    // What this PC shows meanwhile. An online price is a SUGGESTION until Blink accepts it.
    const patch: Partial<LocalProduct> = { updated_at: now().toISOString() };
    if ("title" in changes) patch.title = changes.title as string;
    if ("barcodes" in changes) patch.barcodes = barcodes;
    if ("pos_price" in changes) {
      patch.pos_price = form.price;
      patch.price = form.price;
    }
    if ("online_price" in changes) {
      patch.suggested_price = form.onlinePrice;
      patch.suggestion_status = "pending";
    }
    if ("min_stock" in changes) patch.min_stock = form.minStock;
    if ("category" in changes) patch.category = form.category;
    if ("sale_unit" in changes) patch.sale_unit = form.unit.toLowerCase();
    if ("image" in changes) {
      patch.image = form.image;
      patch.photos = form.image ? [form.image] : [];
    }
    if ("production_date" in changes) patch.production_date = form.productionDate;
    if ("expiry_date" in changes) patch.expiry_date = form.expiryDate;
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, (row as unknown as Record<string, unknown>)[k] ?? null]));

    await enqueue(
      db,
      {
        kind: "product.update", payload: { product_id: productId, base, changes }, staffId: who.staffId,
        undo: { patches: [{ table: "products", id: productId, fields: before }] },
        apply: async () => {
          await db.products.update(productId, patch);
          if ("category" in changes && form.category && !(await db.categories.get(form.category))) await db.categories.put({ id: form.category, name: form.category, product_count: 0 });
        },
      },
      now
    );
    return { success: true, id: productId } as const;
  });
}

/** The editable fields of a local row, as the server compares them (stock and costs are never part of it). */
function editableFields(p: LocalProduct) {
  return {
    title: p.title, description: p.description ?? null, brand: p.brand ?? "", category: p.category, barcodes: p.barcodes, pos_price: p.pos_price ?? null,
    online_price: p.online_price ?? p.price, min_stock: p.min_stock, sale_unit: p.sale_unit, production_date: p.production_date ?? null,
    expiry_date: p.expiry_date ?? null, is_available: p.is_available ?? true, image: p.image,
  };
}

export async function deleteProductsLocal(db: PosLocalDb, ids: string[], who: Who, now: () => Date = () => new Date()): Promise<{ success: true; count: number } | SaveFailure> {
  if (!canWrite(who)) return forbidden;
  return db.transaction("rw", db.tables, async () => {
    let count = 0;
    for (const id of ids) {
      const row = await db.products.get(id);
      if (!row) continue;
      const cost = await db.product_costs.get(id);
      await enqueue(
        db,
        {
          kind: "product.delete", payload: { product_id: id, base: editableFields(row) }, staffId: who.staffId,
          // The batches and movements are refetched with the cost tables if the delete is refused.
          undo: { puts: [{ table: "products", row: row as unknown as Record<string, unknown> }, ...(cost ? [{ table: "product_costs", row: cost as unknown as Record<string, unknown> }] : [])], resetMeta: ["costsCursor"] },
          apply: async () => {
            await db.products.delete(id);
            await db.product_costs.delete(id);
            await db.stock_batches.where("product_id").equals(id).delete();
            await db.stock_movements.where("product_id").equals(id).delete();
          },
        },
        now
      );
      count++;
    }
    return { success: true, count } as const;
  });
}

export type AdjustBody =
  | { direction: "in"; qty: number; sub_reason: string; unit_cost?: number; expiry_date?: string; note?: string }
  | { direction: "out"; qty: number; sub_reason: string; note?: string };

/** A stock change is always a difference (in / out). There is no way to queue "set stock to 12". */
export async function adjustStockLocal(db: PosLocalDb, productId: string, body: AdjustBody, who: Who, now: () => Date = () => new Date()): Promise<{ data: { stock: number } } | { error: string }> {
  if (!canWrite(who)) return { error: "forbidden" };
  return db.transaction("rw", db.tables, async () => {
    const row = await db.products.get(productId);
    if (!row) return { error: "product_not_found" };
    const delta = round3(body.direction === "in" ? body.qty : -body.qty);
    const stock = round3(row.stock + delta);
    await enqueue(
      db,
      {
        kind: "stock.adjust", payload: { product_id: productId, ...body }, staffId: who.staffId,
        undo: { stock: [{ productId, delta: -delta }] },
        apply: async () => {
          await db.products.update(productId, { stock });
        },
      },
      now
    );
    return { data: { stock } };
  });
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export async function saveCategoryLocal(db: PosLocalDb, input: { name: string; renameFrom?: string }, who: Who, now: () => Date = () => new Date()): Promise<SaveResult> {
  if (!canWrite(who)) return forbidden;
  const name = input.name.trim();
  return db.transaction("rw", db.tables, async () => {
    const all = await db.categories.toArray();
    if (all.some((c) => sameName(c.name, name) && c.name !== input.renameFrom)) return { success: false, code: "name_taken", field: "name" } as const;
    const from = input.renameFrom ? all.find((c) => c.name === input.renameFrom) : undefined;
    if (input.renameFrom && !from) return { success: false, code: "category_not_found" } as const;
    const moved = from && from.name !== name ? await db.products.where("category").equals(from.name).toArray() : [];
    const undo: UndoPlan = from
      ? { deletes: [{ table: "categories", id: name }], puts: [{ table: "categories", row: from as unknown as Record<string, unknown> }], patches: moved.map((p) => ({ table: "products", id: p.id, fields: { category: from.name } })) }
      : { deletes: [{ table: "categories", id: name }] };
    await enqueue(
      db,
      {
        kind: "category.save", payload: { name, ...(input.renameFrom ? { rename_from: input.renameFrom } : {}) }, staffId: who.staffId, undo,
        apply: async () => {
          if (from) await db.categories.delete(from.name);
          await db.categories.put({ id: name, name, product_count: from?.product_count ?? 0 });
          for (const p of moved) await db.products.update(p.id, { category: name });
        },
      },
      now
    );
    return { success: true, id: name } as const;
  });
}

export async function deleteCategoryLocal(db: PosLocalDb, name: string, who: Who, now: () => Date = () => new Date()): Promise<{ success: true } | SaveFailure> {
  if (!canWrite(who)) return forbidden;
  return db.transaction("rw", db.tables, async () => {
    const cat = await db.categories.get(name);
    if (!cat) return { success: false, code: "category_not_found" } as const;
    const moved = await db.products.where("category").equals(name).toArray();
    await enqueue(
      db,
      {
        kind: "category.delete", payload: { name }, staffId: who.staffId,
        undo: { puts: [{ table: "categories", row: cat as unknown as Record<string, unknown> }], patches: moved.map((p) => ({ table: "products", id: p.id, fields: { category: name } })) },
        apply: async () => {
          await db.categories.delete(name);
          for (const p of moved) await db.products.update(p.id, { category: "" });
        },
      },
      now
    );
    return { success: true } as const;
  });
}
```
`products` needs a `category` index for `.where("category")`; Task A7's version 4 declares it. (The `category` index is already in Task A7's version 4.)

- [ ] **Step 4: The local stock detail** — append to `src/lib/offline/inventory-data.ts` (and add its test: two open batches ordered expiry-first, a waiting `stock.adjust` shown last with `waiting: true` and `qty_after` equal to the product's current stock, a `reason` filter):

```ts
import type { ProductStock, StockBatch, StockMovement } from "@/lib/blink/types/inventory";
import type { PosLocalDb } from "@/lib/offline/db";
import { opMovements } from "@/lib/offline/op-links";

/** `GET /pos/catalog/products/{id}/stock`, answered from this PC (owner / manager). Waiting operations are listed too. */
export async function loadProductStock(db: PosLocalDb, productId: string, reason?: string): Promise<ProductStock | null> {
  const product = await db.products.get(productId);
  if (!product) return null;
  const [cost, batches, movements, ops] = await Promise.all([
    db.product_costs.get(productId),
    db.stock_batches.where("product_id").equals(productId).toArray(),
    db.stock_movements.where("product_id").equals(productId).toArray(),
    db.outbox.where("status").equals("pending").sortBy("seq"),
  ]);
  const open = batches
    .filter((b) => b.remaining_qty > 0)
    .sort((a, b) => (a.expiry_date ?? "9999").localeCompare(b.expiry_date ?? "9999") || a.received_at.localeCompare(b.received_at));
  const empty = batches.filter((b) => b.remaining_qty === 0).sort((a, b) => b.received_at.localeCompare(a.received_at)).slice(0, 20);

  // Waiting changes, newest last; their before/after are worked back from the stock this PC shows now.
  const waiting: StockMovement[] = [];
  let running = product.stock;
  for (const op of [...ops].reverse()) {
    for (const m of opMovements(op.kind, op.payload, productId)) {
      waiting.unshift({
        id: op.opId, qty_change: m.qty, qty_before: Math.round((running - m.qty) * 1000) / 1000, qty_after: running, reason: m.reason, sub_reason: m.sub_reason,
        ref_type: null, ref_id: null, uncosted_qty: 0, unknown_cost_qty: 0, cost_total: 0, reversed_at: null, note: m.note, staff_id: op.staffId, staff_name: null,
        created_at: op.occurredAt, waiting: true,
      });
      running = Math.round((running - m.qty) * 1000) / 1000;
    }
  }
  const sent = movements.filter((m) => !reason || m.reason === reason).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 200);
  const shownWaiting = waiting.filter((m) => !reason || m.reason === reason).reverse();
  return {
    stock: product.stock,
    owed: Math.max(0, -product.stock),
    avg_cost: cost?.avg_cost ?? null,
    last_cost: cost?.last_cost ?? null,
    value_at_cost: cost?.value_at_cost ?? 0,
    unknown_qty: cost?.unknown_qty ?? 0,
    batches: [...open, ...empty] as StockBatch[],
    movements: [...shownWaiting, ...sent] as StockMovement[],
  };
}
```
(`pending` ops sorted with `sortBy("seq")` — `where("status").equals("pending").sortBy("seq")` is valid Dexie.)

- [ ] **Step 5: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint
git add -A && git commit -m "feat(offline): local product, category and stock writers; local stock detail"
```

---

## Task A10: `/inventory` and `/inventory/categories` read the local copy (POS)

**Files:**
- Create: `src/hooks/use-inventory-data.ts`, `src/hooks/use-catalog-ops.ts`, `src/components/inventory/inventory-page-data.tsx`, `src/components/inventory/categories-page-data.tsx`
- Modify: `src/app/inventory/page.tsx`, `src/app/inventory/categories/page.tsx`

- [ ] **Step 1: The data hook** — `src/hooks/use-inventory-data.ts`

```ts
"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { canHoldCosts } from "@/lib/offline/costs";
import { getMeta } from "@/lib/offline/db";
import { inventoryCategories, localToInventoryProduct } from "@/lib/offline/inventory-data";

/**
 * What the inventory screens show: this PC's products, costs (owner / manager only) and categories, live.
 * `ready` is false until the first full pull has landed.
 */
export function useInventoryData() {
  const { user } = useAuth();
  const { db } = useSync();
  const storeId = user?.storeId ?? "";
  const showCost = canHoldCosts(user?.posRole);

  const local = useLiveQuery(
    async () =>
      db
        ? {
            products: await db.products.toArray(),
            costs: await db.product_costs.toArray(),
            categories: await db.categories.toArray(),
            synced: !!(await getMeta<string>(db, "cursor")),
          }
        : undefined,
    [db]
  );

  return useMemo(() => {
    if (!local) return { ready: false, loading: true, showCost, products: [], categories: [] };
    const costs = new Map(local.costs.map((c) => [c.id, c]));
    return {
      ready: local.synced,
      loading: false,
      showCost,
      products: local.products.map((p) => localToInventoryProduct(p, costs.get(p.id), storeId, showCost)).sort((a, b) => a.name.localeCompare(b.name)),
      categories: inventoryCategories(local.categories, local.products),
    };
  }, [local, storeId, showCost]);
}
```
`src/hooks/use-catalog-ops.ts`:
```ts
"use client";

import { useMemo } from "react";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import {
  adjustStockLocal, createProductLocal, deleteCategoryLocal, deleteProductsLocal, saveCategoryLocal, updateProductLocal,
  type AdjustBody, type ProductForm,
} from "@/lib/offline/catalog-ops";

/** The catalog writers bound to this PC's database and to who is acting. null until the database is open. Each write also asks the engine to send. */
export function useCatalogOps() {
  const { db, syncNow } = useSync();
  const { user } = useAuth();
  const staffId = user?.staff?.id ?? null;
  const role = user?.posRole ?? null;
  return useMemo(() => {
    if (!db) return null;
    const who = { staffId, role };
    const kick = <T extends { success?: boolean }>(r: T): T => {
      if (r.success) syncNow();
      return r;
    };
    return {
      createProduct: async (f: ProductForm) => kick(await createProductLocal(db, f, who)),
      updateProduct: async (id: string, f: ProductForm) => kick(await updateProductLocal(db, id, f, who)),
      deleteProducts: async (ids: string[]) => kick(await deleteProductsLocal(db, ids, who)),
      adjustStock: async (id: string, b: AdjustBody) => {
        const r = await adjustStockLocal(db, id, b, who);
        if ("data" in r) syncNow();
        return r;
      },
      saveCategory: async (name: string, renameFrom?: string) => kick(await saveCategoryLocal(db, { name, renameFrom }, who)),
      deleteCategory: async (name: string) => kick(await deleteCategoryLocal(db, name, who)),
    };
  }, [db, staffId, role, syncNow]);
}
```
- [ ] **Step 2: Thin pages**

`src/components/inventory/inventory-page-data.tsx`:
```tsx
"use client";

import { Loader2, PackageSearch } from "lucide-react";

import { InventoryPageClient } from "@/components/inventory/inventory-page-client";
import { Button } from "@/components/ui/button";
import { useSync } from "@/context/sync-context";
import { useInventoryData } from "@/hooks/use-inventory-data";
import { useTranslation } from "@/hooks/use-translation";

export function InventoryPageData() {
  const { t } = useTranslation();
  const { syncNow } = useSync();
  const { loading, ready, products, categories } = useInventoryData();
  if (loading) {
    return <div className="flex h-[60vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!ready) {
    return (
      <div className="flex h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
        <PackageSearch className="h-10 w-10 text-muted-foreground" aria-hidden />
        <h2 className="font-poppins text-lg font-semibold">{t("pos.firstSyncTitle")}</h2>
        <p className="max-w-sm text-sm text-muted-foreground">{t("pos.firstSyncBody")}</p>
        <Button onClick={syncNow}>{t("pos.firstSyncRetry")}</Button>
      </div>
    );
  }
  return <InventoryPageClient initialProducts={products} categories={categories} />;
}
```
`categories-page-data.tsx` is the same with `CategoriesPageClient initialCategories={categories}` (import from `./categories-page-client`).

`src/app/inventory/page.tsx` becomes:
```tsx
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { InventoryPageData } from "@/components/inventory/inventory-page-data";
import { MainLayout } from "@/components/main-layout";
import { getSession } from "@/lib/auth";

/** Thin page: no shop data is rendered on the server; the screen reads this PC's copy (useInventoryData). */
export default async function InventoryPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <InventoryPageData />
      </MainLayout>
    </AuthGuard>
  );
}
```
`src/app/inventory/categories/page.tsx` likewise with `CategoriesPageData`. Keep `getProducts` / `getCategories` in `actions.ts` only while something else imports them (`grep -rn "getProducts\b\|getCategories\b" src`); `getLowStockProducts`, `getExpiringProducts`, `getProductByBarcode`, `getProductsForExport` stay (other pages and online-only export use them).

- [ ] **Step 3: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(inventory): /inventory and /inventory/categories read this PC's copy"
```

---

## Task A11: Writes go through the queue; online-only parts say so (POS)

**Files:**
- Create: `src/components/sync/online-only.tsx` (skip if Stage 2 created it: reuse)
- Modify: `src/components/inventory/{product-form,adjust-stock-dialog,product-stock-tab,inventory-page-client,product-table,categories-page-client,product-image-picker,product-pricing-panel}.tsx`, `src/locales/{en,fr,ar}/inventory.json`

- [ ] **Step 1: The needs-internet state** — `src/components/sync/online-only.tsx`

```tsx
"use client";

import { WifiOff } from "lucide-react";
import type { ReactNode } from "react";

import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";

/**
 * A control that only works with internet (photo upload, import, Blink Library, invoice scan…).
 * Online: renders its children. Offline: a disabled placeholder with the reason, so it never fails silently.
 */
export function OnlineOnly({ children, inline = false }: { children: ReactNode; inline?: boolean }) {
  const { state } = useSync();
  const { t } = useTranslation();
  if (state.connectivity !== "offline") return <>{children}</>;
  return (
    <span className={inline ? "inline-flex items-center gap-1.5 text-sm text-muted-foreground" : "flex items-center gap-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground"} role="note">
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
      {t("sync.needsInternet")}
    </span>
  );
}
```
Add `"sync.needsInternet"` to `src/locales/{en,fr,ar}/sync.json`: en "Needs internet", fr "Nécessite internet", ar "يحتاج إلى اتصال بالانترنيت".

- [ ] **Step 2: `product-form.tsx`** — replace `import { addProduct, updateProduct } from "@/app/inventory/actions";` with
```ts
import { useCatalogOps } from "@/hooks/use-catalog-ops";
import { saveFailure } from "@/lib/offline/save-failure";
```
and add `const ops = useCatalogOps();` under `const { formatCurrency } = useCurrency();`. In `onSubmit`, replace everything from `const formData = new FormData();` through `const result = await action(formData);` (the block quoted in the current file, including the `expectedUpdatedAt` line, the `Object.entries(restOfData)` loop and `const action = product ? updateProduct : addProduct;`) with:

```ts
    if (!ops) {
      toast({ variant: "destructive", title: t("pos.tillNotReady") });
      return;
    }
    // Same date handling as before: the day part of the ISO string.
    const day = (d: Date | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : null);
    const input = {
      name: data.name,
      barcodes: data.barcodes.map((b) => b.value),
      price: data.price,
      onlinePrice: Number.isFinite(data.onlinePrice) ? data.onlinePrice : undefined,
      // Create only: the buy price and the stock of the opening arrival. An edit never sends them.
      costPrice: product ? null : (data.costPrice ?? null),
      stock: product ? undefined : data.stock,
      minStock: data.minStock ?? 0,
      category: data.categoryId && data.categoryId !== "__none__" ? data.categoryId : "",
      unit: data.unit,
      image: data.image ?? "",
      productionDate: day(data.productionDate),
      expiryDate: day(data.expiryDate),
    };
    const saved = product ? await ops.updateProduct(product.id, input) : await ops.createProduct(input);
    const result: { success?: boolean; errors?: Record<string, string[]>; message?: string } = saved.success ? { success: true } : saveFailure(saved, t);
```
The code after it (`if (result.success) … else if (result.errors) … else toast(...)`) is unchanged. The photo picker and pricing panel are online-only (Step 6).

- [ ] **Step 3: `adjust-stock-dialog.tsx`** — replace `import { adjustStock } from "@/app/inventory/stock-actions";` with `import { useCatalogOps } from "@/hooks/use-catalog-ops";`, add `const ops = useCatalogOps();` with the other hooks, and replace `const res = await adjustStock(product.id, body);` with
```ts
    const res = ops ? await ops.adjustStock(product.id, body) : { error: t("pos.tillNotReady") };
```
The next lines (`if (res.error || !res.data)` … `onDone(res.data.stock)`) read the same shape: `{ data: { stock } }` or `{ error }`. Add to the failure toast: if `res.error === "forbidden"` use `t("inventory.local.err.forbidden")` as the description. (`ProductSheet` already passes `onDone`.)

- [ ] **Step 4: `product-stock-tab.tsx`** — remove the import of `getProductStock` (keep `setBatchCost`), add
```ts
import { useLiveQuery } from "dexie-react-hooks";
import { useSync } from "@/context/sync-context";
import { loadProductStock } from "@/lib/offline/inventory-data";
import { OnlineOnly } from "@/components/sync/online-only";
```
Replace the block from `const [data, setData] = useState<ProductStock | null>(null);` / `error` / `loading` states and `const load = useCallback(...)` and `useEffect(() => { void load(); }, [load, version]);` with:
```ts
  const { db } = useSync();
  // Live: a change made here (or a sync) shows at once. `version` is bumped after an adjustment.
  const data = useLiveQuery(async () => (db ? await loadProductStock(db, productId, reason === ALL ? undefined : reason) : undefined), [db, productId, reason, version]);
```
Delete `void load();` after `saveCost` (the live query refreshes itself once the sync brings the new batch cost), and replace the two early returns `if (loading && !data) …` / `if (error && !data) …` / `if (!data) return null;` with
```tsx
  if (data === undefined) {
    return (
      <div className="flex justify-center py-10">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (data === null) return <p className="py-6 text-sm text-destructive">{t("inventory.local.err.product_not_found")}</p>;
```
Wrap the control that opens the buy-price dialog (the button whose handler calls `setCostBatch(b)`, near line 158) in `<OnlineOnly inline>…</OnlineOnly>`: batch ids exist on the server only. In the movements table, show a small badge `{m.waiting && <Badge variant="outline">{t("inventory.local.waiting")}</Badge>}` next to the reason label.

- [ ] **Step 5: Deleting** — `inventory-page-client.tsx`: replace `import { deleteMultipleProducts, getProductsForExport } from "@/app/inventory/actions";` with `import { getProductsForExport } from "@/app/inventory/actions";` and `import { useCatalogOps } from "@/hooks/use-catalog-ops";`; add `const ops = useCatalogOps();` after `const { toast } = useToast();`; replace `const result = await deleteMultipleProducts(selectedProductIds);` with
```ts
    const result = ops ? await ops.deleteProducts(selectedProductIds) : ({ success: false, code: "forbidden" } as const);
```
and its toasts: `description: result.error` becomes `description: t("inventory.local.err.forbidden")` (the only failure the writer returns here); success toast text unchanged (`result.count`). Wrap the **Import** button and the **Export** dropdown in `<OnlineOnly inline>…</OnlineOnly>`.

`product-table.tsx`: replace `import { deleteProduct } from "@/app/inventory/actions";` with the `useCatalogOps` import, add `const ops = useCatalogOps();`, and replace `const result = await deleteProduct(selectedProduct.id);` with
```ts
    const result = ops ? await ops.deleteProducts([selectedProduct.id]) : ({ success: false, code: "forbidden" } as const);
```
and `description: result.error || t("inventory.deleteFailedDescription")` with `description: t("inventory.deleteFailedDescription")`.

- [ ] **Step 6: Categories and the other online-only parts**

`categories-page-client.tsx`: replace the import of `upsertCategory, deleteCategory` with `useCatalogOps` + `saveFailure`; add `const ops = useCatalogOps();`; in `onSubmit` replace the `formData` block and `const result = await upsertCategory(formData);` with
```ts
        const saved = ops ? await ops.saveCategory(data.name, data.id || undefined) : null;
        const result: { success?: boolean; errors?: Record<string, string[]>; message?: string } = !saved ? { message: t("pos.tillNotReady") } : saved.success ? { success: true } : saveFailure(saved, t);
```
(the rest of `onSubmit` is unchanged) and in `handleConfirmDelete` replace `const result = await deleteCategory(selectedCategory.id);` with
```ts
        const done = ops ? await ops.deleteCategory(selectedCategory.id) : null;
        const result = done?.success ? { success: true as const } : { success: false as const, error: t("inventory.local.err.category_not_found") };
```
Wrap the category import control (`CategoryImportDialog` trigger) in `<OnlineOnly inline>`.

`product-image-picker.tsx`: wrap the upload / URL-import controls in `<OnlineOnly>`; when offline the field keeps its current image and a text input for nothing. `product-pricing-panel.tsx`: wrap the part that calls `getPriceHistory` (price history / review panel) in `<OnlineOnly>`. `import-dialog.tsx` is reachable only through the wrapped Import button.

- [ ] **Step 7: Texts** — add to `src/locales/en/inventory.json`:

```json
    "inventory.local.waiting": "Waiting",
    "inventory.local.err.barcode_taken": "This barcode is already used by {{title}}.",
    "inventory.local.err.name_taken": "A category with this name already exists.",
    "inventory.local.err.forbidden": "Only the owner or a manager can do this.",
    "inventory.local.err.product_not_found": "This product is not on this PC any more.",
    "inventory.local.err.category_not_found": "This category is not on this PC any more."
```
`fr`:
```json
    "inventory.local.waiting": "En attente",
    "inventory.local.err.barcode_taken": "Ce code-barres est déjà utilisé par {{title}}.",
    "inventory.local.err.name_taken": "Une catégorie portant ce nom existe déjà.",
    "inventory.local.err.forbidden": "Seul le propriétaire ou un gérant peut faire cela.",
    "inventory.local.err.product_not_found": "Ce produit n'est plus sur ce PC.",
    "inventory.local.err.category_not_found": "Cette catégorie n'est plus sur ce PC."
```
`ar`:
```json
    "inventory.local.waiting": "في الانتظار",
    "inventory.local.err.barcode_taken": "هذا الباركود مستعمل بالفعل في المنتج {{title}}.",
    "inventory.local.err.name_taken": "توجد فئة بهذا الاسم بالفعل.",
    "inventory.local.err.forbidden": "هذا الإجراء للمالك أو المسير فقط.",
    "inventory.local.err.product_not_found": "هذا المنتج لم يعد موجوداً على هذا الحاسوب.",
    "inventory.local.err.category_not_found": "هذه الفئة لم تعد موجودة على هذا الحاسوب."
```
Run the repo's locale check if it has one (`grep -n locales package.json`); otherwise `node -e` that every key of `en` exists in `fr` and `ar` for the three files.

- [ ] **Step 8: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(inventory): product, stock and category writes go through the queue; online-only parts say so"
```

---

## Task A12: Cache the shells, warm them up, packs read-only (POS)

**Files:**
- Create: `src/lib/offline/thin-pages.ts` (+ test), `src/lib/offline/warm-shells.ts`, `src/components/packs/packs-page-data.tsx`, `src/components/packs/packs-read-only.tsx`
- Modify: `src/app/sw.ts`, `src/context/sync-context.tsx`, `src/app/packs/page.tsx`, `src/locales/{en,fr,ar}/packs.json`

- [ ] **Step 1: One list for the service worker and the warm-up** — failing test `src/lib/offline/__tests__/thin-pages.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import { THIN_PAGES, detailShellFor } from "@/lib/offline/thin-pages";

describe("thin pages", () => {
  it("lists the pages that can be served from the cache", () => {
    expect(THIN_PAGES).toEqual(expect.arrayContaining(["/pos", "/inventory", "/inventory/categories", "/packs"]));
  });
  it("answers a detail path with its shell, and nothing else", () => {
    expect(detailShellFor("/suppliers/abc")).toBeNull(); // added in 3B
    expect(detailShellFor("/inventory/categories")).toBeNull();
  });
});
```
`src/lib/offline/thin-pages.ts`:
```ts
/**
 * Pages whose server-rendered HTML holds no shop data (they read the local database), so their shell may
 * be cached and served with no internet. ONLY add a path once its page is thin. Shared by the service
 * worker (cache rule) and the warm-up (fetch once while online so the shell is cached before it is needed).
 */
export const THIN_PAGES: string[] = ["/pos", "/inventory", "/inventory/categories", "/packs"];

/**
 * Detail routes (`/suppliers/<id>`): one cached shell serves every id (spike rule 3). `pattern` matches
 * the path, `warm` is a path that is fetched online to cache the shell (any id works: the page is thin).
 */
export const DETAIL_SHELLS: { pattern: RegExp; warm: string }[] = [];

/** The shell path to warm / look up for a detail URL, or null. */
export function detailShellFor(pathname: string): string | null {
  return DETAIL_SHELLS.find((d) => d.pattern.test(pathname))?.warm ?? null;
}
```
(3B adds the suppliers entry.) If Stage 2 already added a list like this, merge into it instead.

- [ ] **Step 2: Service worker** — `src/app/sw.ts`: replace `const THIN_PAGES = new Set(["/pos"]);` (1A) with
```ts
import { DETAIL_SHELLS, THIN_PAGES as THIN_LIST } from "@/lib/offline/thin-pages";

const THIN_PAGES = new Set(THIN_LIST);
```
(import at the top of the file). Detail pages: add this matcher right after the thin-pages matcher in `runtimeCaching`, and a strategy that answers any detail document with the cached shell of its route:
```ts
const detailStrategy = new NetworkFirst({
  cacheName: "page-shells",
  networkTimeoutSeconds: 4,
  plugins: [
    {
      // Every id shares ONE cached document, keyed by the route's warm path.
      cacheKeyWillBeUsed: async ({ request }) => {
        const url = new URL(request.url);
        const shell = DETAIL_SHELLS.find((d) => d.pattern.test(url.pathname))?.warm ?? url.pathname;
        return url.origin + shell + shellKind(request);
      },
      cacheWillUpdate: async ({ response }) => (response.status === 200 && !response.redirected ? response : null),
    },
  ],
});
```
```ts
    {
      matcher: ({ url, sameOrigin, request }) => sameOrigin && request.method === "GET" && DETAIL_SHELLS.some((d) => d.pattern.test(url.pathname)),
      handler: detailStrategy,
    },
```
(With an empty `DETAIL_SHELLS` this matches nothing until 3B.) Check `@/` aliases resolve in `sw.ts`'s build (`tsconfig` paths; the existing sw imports only `serwist`): if the Serwist webpack config does not resolve `@/`, import with a relative path `../lib/offline/thin-pages`.

- [ ] **Step 3: Warm-up** — `src/lib/offline/warm-shells.ts`
```ts
import { DETAIL_SHELLS, THIN_PAGES } from "@/lib/offline/thin-pages";

/**
 * Fetch each thin page once while online, so the service worker has its shell before the connection drops
 * (a page only gets cached when it is visited). Best effort; never throws.
 */
export async function warmShells(fetcher: typeof fetch = fetch): Promise<void> {
  for (const path of [...THIN_PAGES, ...DETAIL_SHELLS.map((d) => d.warm)]) {
    try {
      await fetcher(path, { credentials: "same-origin", headers: { Accept: "text/html" } });
    } catch {
      return; // offline again: stop
    }
  }
}
```
`sync-context.tsx`: add `import { warmShells } from "@/lib/offline/warm-shells";` and, after the connectivity toast effect:
```tsx
  // Once per page load, a few seconds after the first successful round: cache the shells of the offline pages.
  const warmed = useRef(false);
  useEffect(() => {
    if (state.connectivity !== "online" || warmed.current) return;
    warmed.current = true;
    const timer = window.setTimeout(() => void warmShells(), 5_000);
    return () => window.clearTimeout(timer);
  }, [state.connectivity]);
```
- [ ] **Step 4: Packs, read only offline** — `src/app/packs/page.tsx` keeps its role check and becomes thin:
```tsx
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PacksPageData } from "@/components/packs/packs-page-data";
import { getSession } from "@/lib/blink/session";

export default async function PacksPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  // Owner / manager only (the server enforces it too).
  if (session.posRole !== "owner" && session.posRole !== "manager") redirect("/");
  return (
    <AuthGuard>
      <MainLayout>
        <PacksPageData />
      </MainLayout>
    </AuthGuard>
  );
}
```
`src/components/packs/packs-page-data.tsx`:
```tsx
"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { getPacksPageData, type PacksPageData as Data } from "@/app/packs/actions";
import { PacksPageClient } from "@/components/packs/packs-page-client";
import { PacksReadOnly } from "@/components/packs/packs-read-only";

/**
 * Online: the page as it always was. Offline (or the server cannot be reached): the packs this till sells,
 * read only. Packs are managed through blink-server's merchant endpoints, which have no offline queue yet.
 */
export function PacksPageData() {
  const [data, setData] = useState<Data | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let live = true;
    getPacksPageData()
      .then((d) => live && (d.error ? setOffline(true) : setData(d)))
      .catch(() => live && setOffline(true));
    return () => {
      live = false;
    };
  }, []);

  if (offline) return <PacksReadOnly />;
  if (!data) return <div className="flex h-[60vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  return <PacksPageClient data={data} />;
}
```
`src/components/packs/packs-read-only.tsx`:
```tsx
"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { WifiOff } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { useSync } from "@/context/sync-context";
import { useCurrency } from "@/hooks/use-currency";
import { useTranslation } from "@/hooks/use-translation";

export function PacksReadOnly() {
  const { t } = useTranslation();
  const { db } = useSync();
  const { formatCurrency } = useCurrency();
  const packs = useLiveQuery(async () => (db ? (await db.packs.toArray()).sort((a, b) => a.name.localeCompare(b.name)) : undefined), [db]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
      <div>
        <h1 className="font-poppins text-2xl font-semibold">{t("packs.offline.title")}</h1>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden />
          {t("packs.offline.subtitle")}
        </p>
      </div>
      {packs?.length === 0 && <p className="text-sm text-muted-foreground">{t("packs.offline.empty")}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {packs?.map((pack) => (
          <Card key={pack.id}>
            <CardContent className="flex flex-col gap-2 p-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{pack.name}</span>
                <span className="font-semibold">{formatCurrency(pack.price)}</span>
              </div>
              {pack.savings > 0 && <p className="text-xs text-muted-foreground">{t("packs.offline.saves", { amount: formatCurrency(pack.savings) })}</p>}
              <ul className="text-sm text-muted-foreground">
                {pack.items.map((i) => (
                  <li key={i.product_id}>
                    {i.name} × {i.quantity}
                    {i.free_qty > 0 ? ` (+${i.free_qty})` : ""}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">{t("packs.offline.sellable", { count: pack.max_sellable })}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
```
Texts `src/locales/en/packs.json`:
```json
    "packs.offline.title": "Packs on sale",
    "packs.offline.subtitle": "You are offline. Packs can be created and changed when the internet is back.",
    "packs.offline.empty": "No pack is on sale on this PC.",
    "packs.offline.saves": "Saves {{amount}}",
    "packs.offline.sellable": "{{count}} can be sold with the current stock"
```
`fr`: `"Packs en vente"`, `"Vous êtes hors ligne. Les packs se créent et se modifient quand internet revient."`, `"Aucun pack n'est en vente sur ce PC."`, `"Économie de {{amount}}"`, `"{{count}} vendables avec le stock actuel"`. `ar`: `"الباقات المعروضة للبيع"`, `"أنت غير متصل. يمكن إنشاء الباقات وتعديلها عند عودة الانترنيت."`, `"لا توجد باقة معروضة للبيع على هذا الحاسوب."`, `"توفير {{amount}}"`, `"يمكن بيع {{count}} بالمخزون الحالي"`.

- [ ] **Step 5: Verify and commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint && npm run build
git add -A && git commit -m "feat(offline): cache the inventory and packs shells; packs readable offline"
```

---

## Task A13: Review list — edit conflicts, refusals together, "keep mine" (POS, test first)

Builds on 1B Task 6 (`issueText` in `src/lib/sync-issue-text.ts`, `ReviewList`, `resolveReviewItem`). If the implemented files differ, keep this contract: `issueText(issue)` returns `{ key, receiptNo, saleId, lines }`, `ReviewList` renders one card per item.

**Files:**
- Modify: `src/lib/sync-issue-text.ts`, `src/lib/__tests__/sync-issue-text.test.ts`, `src/app/settings/sync/review/actions.ts`, `src/components/sync/review-list.tsx`, `src/locales/{en,fr,ar}/sync.json`

- [ ] **Step 1: Failing tests** — add to `src/lib/__tests__/sync-issue-text.test.ts`:
```ts
import { groupIssues } from "@/lib/sync-issue-text";

describe("stage 3 issues", () => {
  it("shows both values of an edit conflict, field by field, and says it can be kept", () => {
    const t = issueText({ kind: "edit_conflict", details: { entity: "product", entity_id: "p1", title: "Milk", fields: [{ field: "pos_price", base: 110, mine: 120, theirs: 130 }] } });
    expect(t).toMatchObject({ key: "sync.review.kind.edit_conflict", title: "Milk", keepMine: true });
    expect(t.lines[0]).toEqual({ key: "sync.review.line.conflict", vars: { field: "pos_price", mine: "120", theirs: "130" } });
  });
  it("covers the refusals and information of stage 3", () => {
    expect(issueText({ kind: "rejected_op", details: { own_kind: "product.update", code: "product_not_found", error: "x" } }).lines[0].key).toBe("sync.review.line.rejected");
    expect(issueText({ kind: "depends_on_rejected", details: { own_kind: "po.create", root_kind: "product.create" } }).lines[0].vars).toMatchObject({ root: "product.create", own: "po.create" });
    expect(issueText({ kind: "product_merged", details: { title: "Milk", existing_title: "Milk 1L", barcode: "111" } }).key).toBe("sync.review.kind.product_merged");
    expect(issueText({ kind: "price_suggested", details: { title: "Milk", suggested: 130, current: 120 } }).lines[0].key).toBe("sync.review.line.suggested");
    expect(issueText({ kind: "edit_conflict", details: { fields: [] } }).keepMine).toBe(false);
  });
  it("lists operations refused for the same reason together, root first", () => {
    const items = [
      { id: "1", kind: "depends_on_rejected", details: { group: "g1" } },
      { id: "2", kind: "price_differs", details: {} },
      { id: "3", kind: "rejected_op", details: { group: "g1" } },
      { id: "4", kind: "depends_on_rejected", details: { group: "g1" } },
    ];
    expect(groupIssues(items).map((g) => g.items.map((i) => i.id))).toEqual([["3", "1", "4"], ["2"]]);
  });
});
```
- [ ] **Step 2: Implement** — `src/lib/sync-issue-text.ts`: extend `IssueText` with `title: string | null; keepMine: boolean;` (every existing return gets `title: null, keepMine: false`, or `title: str(d.title)`), add the kinds `edit_conflict`, `rejected_op`, `depends_on_rejected`, `product_merged`, `price_suggested` to `KNOWN`, and branches:

```ts
  } else if (issue.kind === "edit_conflict") {
    const fields = Array.isArray(d.fields) ? (d.fields as Record<string, unknown>[]) : [];
    lines = fields.map((f) => ({ key: "sync.review.line.conflict", vars: { field: str(f.field), mine: String(f.mine ?? ""), theirs: String(f.theirs ?? "") } }));
    keepMine = fields.length > 0 && (d.entity === "product" || d.entity === "supplier");
  } else if (issue.kind === "rejected_op") {
    lines = [{ key: "sync.review.line.rejected", vars: { own: str(d.own_kind), error: str(d.error) } }];
  } else if (issue.kind === "depends_on_rejected") {
    lines = [{ key: "sync.review.line.dependsOn", vars: { own: str(d.own_kind), root: str(d.root_kind) } }];
  } else if (issue.kind === "product_merged") {
    lines = [{ key: "sync.review.line.merged", vars: { title: str(d.title), existing: str(d.existing_title), code: str(d.barcode) } }];
  } else if (issue.kind === "price_suggested") {
    lines = [{ key: "sync.review.line.suggested", vars: { title: str(d.title), suggested: num(d.suggested), current: num(d.current) } }];
  }
```
(declare `let keepMine = false;` next to `let lines`). Add to `MONEY_VARS` in `review-list.tsx`: `suggested`, `current`. Add:
```ts
/** Items with a `group` (a refusal and what depended on it) are shown together, the refusal itself first. */
export function groupIssues<T extends { id: string; kind: string; details: Record<string, unknown> }>(items: T[]): { group: string | null; items: T[] }[] {
  const out: { group: string | null; items: T[] }[] = [];
  const byGroup = new Map<string, { group: string | null; items: T[] }>();
  for (const item of items) {
    const g = typeof item.details?.group === "string" ? item.details.group : null;
    if (!g) {
      out.push({ group: null, items: [item] });
      continue;
    }
    let bucket = byGroup.get(g);
    if (!bucket) {
      bucket = { group: g, items: [] };
      byGroup.set(g, bucket);
      out.push(bucket);
    }
    bucket.items.push(item);
  }
  for (const b of byGroup.values()) b.items.sort((x, y) => Number(x.kind === "depends_on_rejected") - Number(y.kind === "depends_on_rejected"));
  return out;
}
```
- [ ] **Step 3: Action and UI** — `actions.ts`: add
```ts
/** Apply the values typed on the till over the server's (owner / manager). */
export async function keepMineReviewItem(id: string): Promise<{ success: boolean }> {
  if (!(await getSession())) return { success: false };
  try {
    await blinkFetch(`/pos/sync/issues/${encodeURIComponent(id)}/keep-mine`, { method: "POST" });
    return { success: true };
  } catch {
    return { success: false };
  }
}
```
`review-list.tsx`: render `groupIssues(items)` — a group with several items gets a wrapper `<section className="flex flex-col gap-2 rounded-lg border border-dashed p-2">` with a heading `t("sync.review.groupTitle")`; each card shows `text.title` (if any) bold next to the kind; for `text.keepMine` the card has two buttons: **Keep mine** (`keepMine(item.id)` → on success remove the item) and **Keep theirs** (the existing "Mark as checked" action, relabelled `t("sync.review.keepTheirs")` for this kind only). Use the existing `check` helper and add
```tsx
  const keep = (id: string) =>
    startTransition(async () => {
      const res = await keepMineReviewItem(id);
      if (!res.success) {
        toast({ variant: "destructive", title: t("sync.review.failed") });
        return;
      }
      setItems((list) => list.filter((i) => i.id !== id));
      router.refresh();
    });
```
- [ ] **Step 4: Texts** — `sync.json` en:
```json
    "sync.review.groupTitle": "Refused together",
    "sync.review.keepMine": "Keep mine",
    "sync.review.keepTheirs": "Keep theirs",
    "sync.review.kind.edit_conflict": "Edited on two tills",
    "sync.review.kind.rejected_op": "Not saved",
    "sync.review.kind.depends_on_rejected": "Not saved (it needed another record)",
    "sync.review.kind.product_merged": "Product merged with an existing one",
    "sync.review.kind.price_suggested": "Online price sent to Blink",
    "sync.review.line.conflict": "{{field}}: you typed {{mine}}, but it is now {{theirs}}. The current value was kept.",
    "sync.review.line.rejected": "{{own}} was refused: {{error}}",
    "sync.review.line.dependsOn": "{{own}} was not saved because the earlier record ({{root}}) was refused.",
    "sync.review.line.merged": "{{title}} has the same barcode ({{code}}) as {{existing}}, so nothing new was added.",
    "sync.review.line.suggested": "{{title}}: you asked for {{suggested}} online; it is {{current}} until Blink accepts."
```
fr:
```json
    "sync.review.groupTitle": "Refusés ensemble",
    "sync.review.keepMine": "Garder le mien",
    "sync.review.keepTheirs": "Garder l'actuel",
    "sync.review.kind.edit_conflict": "Modifié sur deux caisses",
    "sync.review.kind.rejected_op": "Non enregistré",
    "sync.review.kind.depends_on_rejected": "Non enregistré (il dépendait d'un autre enregistrement)",
    "sync.review.kind.product_merged": "Produit fusionné avec un produit existant",
    "sync.review.kind.price_suggested": "Prix en ligne envoyé à Blink",
    "sync.review.line.conflict": "{{field}} : vous avez saisi {{mine}}, mais la valeur est maintenant {{theirs}}. La valeur actuelle a été gardée.",
    "sync.review.line.rejected": "{{own}} a été refusé : {{error}}",
    "sync.review.line.dependsOn": "{{own}} n'a pas été enregistré car l'enregistrement précédent ({{root}}) a été refusé.",
    "sync.review.line.merged": "{{title}} a le même code-barres ({{code}}) que {{existing}} : rien n'a été ajouté.",
    "sync.review.line.suggested": "{{title}} : vous avez demandé {{suggested}} en ligne ; il reste à {{current}} jusqu'à l'accord de Blink."
```
ar:
```json
    "sync.review.groupTitle": "مرفوضة معاً",
    "sync.review.keepMine": "الإبقاء على ما كتبته",
    "sync.review.keepTheirs": "الإبقاء على الحالي",
    "sync.review.kind.edit_conflict": "تم التعديل على صندوقين",
    "sync.review.kind.rejected_op": "لم يُحفظ",
    "sync.review.kind.depends_on_rejected": "لم يُحفظ (كان يعتمد على تسجيل آخر)",
    "sync.review.kind.product_merged": "تم دمج المنتج مع منتج موجود",
    "sync.review.kind.price_suggested": "أُرسل سعر الانترنيت إلى بلينك",
    "sync.review.line.conflict": "{{field}}: كتبت {{mine}} لكن القيمة الآن {{theirs}}. تم الإبقاء على القيمة الحالية.",
    "sync.review.line.rejected": "تم رفض {{own}}: {{error}}",
    "sync.review.line.dependsOn": "لم يُحفظ {{own}} لأن التسجيل السابق ({{root}}) تم رفضه.",
    "sync.review.line.merged": "{{title}} له نفس الباركود ({{code}}) مثل {{existing}} لذلك لم تتم إضافة شيء.",
    "sync.review.line.suggested": "{{title}}: طلبت {{suggested}} على الانترنيت؛ يبقى {{current}} حتى توافق بلينك."
```
- [ ] **Step 5: Verify and commit**

```bash
npx vitest run src/lib && npm run typecheck && npm run lint && npm run build
git add -A && git commit -m "feat(sync): review list shows edit conflicts, refusals together, keep mine"
```

---

## Task A14: Review of both branches, end-to-end check, spec and wiki

- [ ] **Step 1: Review.** One review pass over `git diff <stage-1-head>...HEAD` in both worktrees, same brief as Stage 0/1, plus:
1. Can any cost field reach the till's `products` copy, the normal pull, a cashier token, or stay on the PC after a cashier unlocks? (Check `PRODUCT_COLS`, `PULL_TABLES.restricted`, `pullChanges`, `clearCosts`, the offline unlock path of 1C.)
2. Can an operation be applied twice (`pos_op_once`, id checks) or applied when something it depends on was refused (`dependencyOutcome`)?
3. After a refusal, does the till return to the server's truth (`revertOps`, `resetMeta`, pull of held rows)?
4. Does a stock adjustment ever send an absolute number? Does `product.delete` use `updated_at`?
5. Does `product.update` for a library product respect `merchantWritableFields`, and does the online price still go through `resolveProductUpdate`?
Fix what it finds; re-run all tests in both worktrees.

- [ ] **Step 2: End-to-end checklist** (production build, Chrome, signed in as owner; "offline" = stop both local servers, as in Stage 0). **Needs** the migration applied and the server running (ask the user).

| # | Do | See |
|---|---|---|
| 1 | After the update, open `/inventory` | One full sync (first-sync screen at most a few seconds), then the list as before; cost columns visible. |
| 2 | Offline: reload `/inventory`, open `/inventory/categories` | Both open from the cache. |
| 3 | Offline: add a product (barcode, price 110, stock 5, cost 80) | Appears at once with "pending" review state; pill "Offline · 1 waiting". |
| 4 | Offline: adjust it +3 (found, cost 80), then −1 (damaged) | Stock 7; the stock tab lists both as "Waiting". |
| 5 | Offline: edit its name and till price; add a category; rename it | Local list follows. |
| 6 | Online again | 5 operations sent once each. `select title, stock from store_products where barcode='…'` → the right stock; `pos_stock_batches` has a batch with `received_at` at the time of step 4; `pos_stock_movements.created_at` also. |
| 7 | Second browser: change the same product's price; first browser (offline) changes it too; reconnect | Server value kept; a "Edited on two tills" item with both values; "Keep mine" applies it and clears the item. |
| 8 | Offline: add a product whose barcode exists on the server | After sync: no duplicate; info item "Product merged"; the local copy shows the existing product only. |
| 9 | Offline: add a product, adjust it, then (before reconnecting) make the server refuse the add (as the user: `update pos_staff set role='cashier'` for the staff member who made it) and reconnect | The add is refused; the adjustment is listed with it under "Refused together"; the product disappears from the list. |
| 10 | Offline: delete a product not touched elsewhere; another product that was renamed elsewhere | First deleted; second "not deleted: changed by someone else" and it comes back. |
| 11 | Unlock as a cashier (staff PIN), open DevTools → Application → IndexedDB | `product_costs`, `stock_batches`, `stock_movements` are empty; the inventory list shows no cost; adjust/delete are refused ("Only the owner or a manager"). |
| 12 | Back as the owner, online | Costs return after the next sync. |
| 13 | Offline: photo upload, Import, Export, batch buy price, price history | Each shows "Needs internet". |
| 14 | Offline: `/packs` | Read-only list of the packs on sale. |
| 15 | Arabic | All new texts in Arabic; tables and the stock tab right-to-left. |

- [ ] **Step 3: Spec** — in `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md` §4.2 add the local tables of 3A (`categories`, `product_costs`, `stock_batches`, `stock_movements`) and say the cost tables are owner/manager-only and cleared when another role acts; §5 row "Depends on a rejected operation": "…the operation carries `needs` (op ids); the server checks them before running it; the review list groups them with the first refusal"; §5 row "Edit": "…the till sends what it saw (`base`) with each changed field"; §5 row "Delete": "…'not changed' means the editable fields, not `updated_at`".

- [ ] **Step 4: Wiki** — update `entities/blink-pos.md` (3A: tables, wrappers, `needs`, aliases, cost tables, the 14 decisions) and append to `log.md`.

---

# PART 3B — SUPPLIERS AND PURCHASES

**Needs 3A merged:** `needs` / `statusOf` (A2), `pos-sync-merge.ts` (A3), `rejectWithIssue` / `conflictOutcome` (A4), aliases and `pos_op_once` (A1, A2), `OP_LINKS`, `revertOps`, held rows (A8), `OnlineOnly` (A11), thin-page lists (A12), review texts (A13). Part 3B has its own migration (`20261208130000_pos_offline_suppliers.sql`) and Dexie version 5.

## File map (3B)

**SERVER**
| File | Responsibility |
|---|---|
| `supabase/migrations/20261208130000_pos_offline_suppliers.sql`, `scripts/sql/pos-offline-suppliers-scenarios.sql` | Tombstones, client-id trigger, wrappers for payment / direct purchase / purchase order create + receive |
| `src/db/schema/pos.ts` | none (functions only) |
| `src/lib/pos-sync-purchases.ts` (+ test) | Payloads and outcomes for payments, purchase orders, direct purchases; `rpcRefusal` |
| `src/lib/pos-sync-suppliers.ts` (+ test) | Supplier payloads, field values, merge by name |
| `src/lib/pos-sync-handlers.ts` | `supplier.*`, `supplier.payment.*`, `po.*`, `directPurchase.*` |
| `src/routes/pos/suppliers/crud.ts` | `export` of `toColumns` (keyword only) |
| `src/lib/pos-sync-pull.ts` (+ test), `src/lib/pos-sync-conflicts.ts` | Supplier tables; keep-mine for suppliers |

**POS**
| File | Responsibility |
|---|---|
| `src/lib/offline/types.ts`, `db.ts`, `op-links.ts`, `pull-apply.ts`, `engine.ts` | Tables v5, links, protection, pull tables |
| `src/lib/offline/supplier-data.ts` (+ test) | Local rows → the view models the supplier screens use |
| `src/lib/offline/supplier-ops.ts`, `purchase-ops.ts` (+ tests) | Local writers |
| `src/lib/offline/po-finder.ts` (+ test) | The purchase screen's search, scan and "usual products" from local data |
| `src/hooks/use-route-id.ts` (+ test), `use-supplier-data.ts`, `use-supplier-ops.ts` | Hooks |
| `src/app/suppliers/{page,[id]/page,new-purchase-order/page}.tsx`, `src/app/purchases/page.tsx`, `src/components/{suppliers,purchases}/*-data.tsx` | Thin pages |
| `src/components/suppliers/*`, `src/components/purchases/*`, `src/components/purchase-order/*` | Read local, write through the queue |
| `src/lib/offline/thin-pages.ts` | Supplier pages and the detail shell |
| `src/lib/sync-issue-text.ts`, locales | Supplier texts |

---

## Task B1: Migration — tombstones, client ids, dated purchases and payments (SERVER, scenarios first)

**Files:**
- Create: `supabase/migrations/20261208130000_pos_offline_suppliers.sql`, `scripts/sql/pos-offline-suppliers-scenarios.sql`

- [ ] **Step 1: Scenarios first** — `scripts/sql/pos-offline-suppliers-scenarios.sql`

```sql
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users (id) VALUES ('a0000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO users (id) VALUES ('a0000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO stores (id, owner_id, name) VALUES ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Scenario shop');
INSERT INTO store_products (id, store_id, title, price, pos_price, stock, sale_unit) VALUES
  ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Milk', 120, 110, 10, 'each'),
  ('c0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'Rice', 200, 190, 0, 'each'),
  ('c0000000-0000-0000-0000-000000000003', 'b0000000-0000-0000-0000-000000000001', 'Twin of Rice (live function)', 200, 190, 0, 'each');
INSERT INTO pos_suppliers (id, store_id, name, phone, balance) VALUES
  ('d0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Acme', '0550', 100);

CREATE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'SCENARIO FAILED: %', label; END IF; RAISE NOTICE 'ok: %', label; END $$;
CREATE FUNCTION pg_temp.hours_ago(h numeric) RETURNS timestamptz LANGUAGE sql AS $$ SELECT now() - make_interval(secs => h * 3600) $$;
CREATE TEMP TABLE r (name text, v jsonb);

-- 1. A payment made on a till: its id is kept, the balance goes down, the date is when it happened.
INSERT INTO r SELECT 's1', pos_supplier_payment_offline('b0000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001',
  'f2000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 30, 'cash', pg_temp.hours_ago(4), NULL, 'a0000000-0000-0000-0000-000000000001');
SELECT pg_temp.ok('s1 payment id kept, dated 4 h ago', (SELECT amount = 30 AND payment_date < now() - interval '3 hours 59 minutes' FROM pos_supplier_payments WHERE id = 'f2000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s1 balance 100 -> 70', (SELECT balance = 70 FROM pos_suppliers WHERE id = 'd0000000-0000-0000-0000-000000000001'));
INSERT INTO r SELECT 's1b', pos_supplier_payment_offline('b0000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001',
  'f2000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', 30, 'cash', pg_temp.hours_ago(4), NULL, NULL);
SELECT pg_temp.ok('s1 repeat is a duplicate and moves nothing', (SELECT (v->>'duplicate')::boolean FROM r WHERE name = 's1b') AND (SELECT balance = 70 FROM pos_suppliers WHERE id = 'd0000000-0000-0000-0000-000000000001'));

-- 2. A payment bigger than the balance: allowed (spec: recorded, a balance below zero is flagged by the handler).
INSERT INTO r SELECT 's2', pos_supplier_payment_offline('b0000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000002',
  'f2000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-000000000001', 100, NULL, now(), NULL, NULL);
SELECT pg_temp.ok('s2 balance below zero is recorded and reported', (SELECT (v->>'balance')::numeric = -30 FROM r WHERE name = 's2'));

-- 3. Direct purchase: id kept, stock up, a batch and movement dated then.
INSERT INTO r SELECT 's3', pos_direct_purchase_offline('b0000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000003',
  'f3000000-0000-0000-0000-000000000001', 'Corner shop', NULL,
  '[{"product_id":"c0000000-0000-0000-0000-000000000002","quantity":6,"cost_price":150}]', pg_temp.hours_ago(6), NULL, NULL);
SELECT pg_temp.ok('s3 id kept, total 900, dated', (SELECT total_cost = 900 AND purchase_date < now() - interval '5 hours 59 minutes' FROM pos_direct_purchases WHERE id = 'f3000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s3 stock 0 -> 6, cost 150', (SELECT stock = 6 AND cost_price = 150 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000002'));
SELECT pg_temp.ok('s3 batch and movement dated 6 h ago', (SELECT count(*) = 1 FROM pos_stock_batches WHERE source = 'direct_purchase' AND source_id = 'f3000000-0000-0000-0000-000000000001' AND received_at < now() - interval '5 hours 59 minutes' AND unit_cost = 150)
  AND (SELECT count(*) = 1 FROM pos_stock_movements WHERE ref_type = 'direct_purchase' AND ref_id = 'f3000000-0000-0000-0000-000000000001' AND created_at < now() - interval '5 hours 59 minutes'));
-- the same purchase through the live function: same stock, same cost, same batch cost (parity)
SELECT pos_direct_purchase_create('b0000000-0000-0000-0000-000000000001', 'Corner shop', NULL,
  '[{"product_id":"c0000000-0000-0000-0000-000000000003","quantity":6,"cost_price":150}]', NULL, NULL);
SELECT pg_temp.ok('s3 parity with the live function', (SELECT a.stock = b.stock AND a.cost_price = b.cost_price FROM store_products a, store_products b WHERE a.id = 'c0000000-0000-0000-0000-000000000002' AND b.id = 'c0000000-0000-0000-0000-000000000003')
  AND (SELECT (SELECT unit_cost FROM pos_stock_batches WHERE product_id = 'c0000000-0000-0000-0000-000000000002' AND source = 'direct_purchase') = (SELECT unit_cost FROM pos_stock_batches WHERE product_id = 'c0000000-0000-0000-0000-000000000003' AND source = 'direct_purchase')));

-- 4. Purchase order, not received: id kept, pending, balance untouched, ordered 3 h ago.
INSERT INTO r SELECT 's4', pos_po_create_offline('b0000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000004', 'f4000000-0000-0000-0000-000000000001',
  'd0000000-0000-0000-0000-000000000001', pg_temp.hours_ago(3), NULL, 'weekly',
  '[{"product_id":"c0000000-0000-0000-0000-000000000001","quantity":10,"cost_price":80}]', false, NULL, NULL, NULL);
SELECT pg_temp.ok('s4 id kept, pending, ordered 3 h ago', (SELECT status = 'pending' AND total_cost = 800 AND order_date < now() - interval '2 hours 59 minutes' FROM pos_purchase_orders WHERE id = 'f4000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s4 balance unchanged', (SELECT balance = -30 FROM pos_suppliers WHERE id = 'd0000000-0000-0000-0000-000000000001'));

-- 5. Receive 4 of the 10, by product: stock +4, supplier charged 320, batch dated, status partial.
INSERT INTO r SELECT 's5', pos_po_receive_offline('b0000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000005', 'f4000000-0000-0000-0000-000000000001',
  '[{"product_id":"c0000000-0000-0000-0000-000000000001","received_now":4}]', pg_temp.hours_ago(2));
SELECT pg_temp.ok('s5 stock 10 -> 14', (SELECT stock = 14 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s5 charged 320 and partially received', (SELECT balance = 290 FROM pos_suppliers WHERE id = 'd0000000-0000-0000-0000-000000000001') AND (SELECT status = 'partially_received' FROM pos_purchase_orders WHERE id = 'f4000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s5 batch dated 2 h ago at cost 80', (SELECT count(*) = 1 FROM pos_stock_batches WHERE source = 'purchase_order' AND source_id = 'f4000000-0000-0000-0000-000000000001' AND unit_cost = 80 AND received_at < now() - interval '1 hour 59 minutes'));

-- 6. Receiving more than was ordered is refused with the live code; nothing is left behind.
DO $$ BEGIN
  PERFORM pos_po_receive_offline('b0000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000006', 'f4000000-0000-0000-0000-000000000001',
    '[{"product_id":"c0000000-0000-0000-0000-000000000001","received_now":7}]', now());
  RAISE EXCEPTION 'SCENARIO FAILED: over-receive accepted';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE '%code:over_receive%' THEN RAISE; END IF;
  RAISE NOTICE 'ok: s6 over-receive refused';
END $$;

-- 7. A product that is not on the order: item_not_found.
DO $$ BEGIN
  PERFORM pos_po_receive_offline('b0000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000007', 'f4000000-0000-0000-0000-000000000001',
    '[{"product_id":"c0000000-0000-0000-0000-000000000002","received_now":1}]', now());
  RAISE EXCEPTION 'SCENARIO FAILED: unknown line accepted';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE '%code:item_not_found%' THEN RAISE; END IF;
  RAISE NOTICE 'ok: s7 unknown line refused';
END $$;

-- 8. Created and received now, paid in part: one transaction, dated, balance and payment right.
INSERT INTO r SELECT 's8', pos_po_create_offline('b0000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000008', 'f4000000-0000-0000-0000-000000000002',
  'd0000000-0000-0000-0000-000000000001', pg_temp.hours_ago(1), NULL, NULL,
  '[{"product_id":"c0000000-0000-0000-0000-000000000001","quantity":5,"cost_price":90}]', true, '{"mode":"partial","amount":100}', NULL, NULL);
SELECT pg_temp.ok('s8 completed, stock 14 -> 19', (SELECT status = 'completed' FROM pos_purchase_orders WHERE id = 'f4000000-0000-0000-0000-000000000002') AND (SELECT stock = 19 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s8 balance 290 + 450 - 100 = 640', (SELECT balance = 640 FROM pos_suppliers WHERE id = 'd0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s8 the payment is dated like the order', (SELECT count(*) = 1 FROM pos_supplier_payments WHERE notes = 'Order received' AND payment_date < now() - interval '59 minutes'));

-- 9. The id trigger is inert for the live app: a normal create still gets its own id.
SELECT pg_temp.ok('s9 live create unaffected', (SELECT pos_purchase_order_create('b0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001', NULL, NULL,
  '[{"product_id":"c0000000-0000-0000-0000-000000000001","quantity":1,"cost_price":1}]', NULL, NULL)) IS NOT NULL);

-- 10. Deleting a supplier / payment / order / direct purchase leaves a tombstone for the tills.
DELETE FROM pos_supplier_payments WHERE id = 'f2000000-0000-0000-0000-000000000002';
SELECT pg_temp.ok('s10 payment tombstone', EXISTS (SELECT 1 FROM pos_tombstones WHERE table_name = 'pos_supplier_payments' AND row_id = 'f2000000-0000-0000-0000-000000000002'));
DELETE FROM pos_direct_purchases WHERE id = 'f3000000-0000-0000-0000-000000000001';
SELECT pg_temp.ok('s10 direct purchase tombstone', EXISTS (SELECT 1 FROM pos_tombstones WHERE table_name = 'pos_direct_purchases' AND row_id = 'f3000000-0000-0000-0000-000000000001'));

ROLLBACK;
```
Expected: 21 `ok:` lines (3 + 1 + 4 + 2 + 3 + 1 + 1 + 3 + 1 + 2).

- [ ] **Step 2: Run, expect failure** — `scripts/scratch-db.sh psql -f scripts/sql/pos-offline-suppliers-scenarios.sql` → `function pos_supplier_payment_offline(...) does not exist`.

- [ ] **Step 3: The migration** — `supabase/migrations/20261208130000_pos_offline_suppliers.sql`

```sql
-- Blink POS — offline suppliers and purchases (stage 3B). Handlers: src/lib/pos-sync-handlers.ts
-- "supplier.*", "supplier.payment.*", "po.*", "directPurchase.*".
--
-- NO live function is replaced. The live functions of 20261129121040_pos_suppliers.sql (as redefined by
-- 20261205170100_pos_inventory_callers.sql and 20261205160000_pos_po_receive_now.sql) are CALLED, so the
-- stock, batch, cost, price-history and supplier-balance rules are the online ones. Around them:
--   * pos_apply_client_id: a BEFORE INSERT trigger that gives a new purchase order / direct purchase /
--     supplier payment the id the till chose. It acts ONLY when the wrapper has set the transaction-local
--     setting blink.client_id_<table>; the live app never sets it, so the trigger is inert for it.
--   * "dated when it happened" (spec §5): the wrappers move order_date / purchase_date / payment_date and the
--     batch / movement / price-history dates made in THIS transaction (created_at >= now(), the transaction
--     start) back to p_at. See 20261208120000_pos_offline_stock.sql for the same reasoning.
--   * pos_op_once: each wrapper is atomic and repeat-safe.
-- Errors are the live ones: raise exception 'code:<code>[:<arg>]'.

-- ─── Deleted rows are remembered for the tills ───────────────────────
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pos_suppliers', 'pos_supplier_payments', 'pos_supplier_credits', 'pos_purchase_orders', 'pos_direct_purchases'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_tombstone ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_tombstone AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.pos_tombstone()', t, t);
  END LOOP;
END $$;

-- ─── The id a till chose ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pos_apply_client_id() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE k text := 'blink.client_id_' || TG_TABLE_NAME; v text := nullif(current_setting(k, true), '');
BEGIN
  IF v IS NOT NULL THEN
    NEW.id := v::uuid;
    PERFORM set_config(k, '', true);
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pos_purchase_orders', 'pos_direct_purchases', 'pos_supplier_payments'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_client_id ON public.%I', t, t);
    EXECUTE format('CREATE TRIGGER trg_%s_client_id BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.pos_apply_client_id()', t, t);
  END LOOP;
END $$;

-- ─── Supplier payment ────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pos_supplier_payment_offline(
  p_store uuid, p_op uuid, p_payment_id uuid, p_supplier uuid, p_amount numeric, p_notes text, p_at timestamptz, p_staff uuid, p_actor uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v jsonb; v_at timestamptz := least(coalesce(p_at, now()), now());
BEGIN
  IF NOT pos_op_once(p_store, p_op) THEN RETURN jsonb_build_object('duplicate', true); END IF;
  PERFORM set_config('blink.client_id_pos_supplier_payments', p_payment_id::text, true);
  v := pos_supplier_payment_save(p_store, p_supplier, NULL, p_amount, p_notes, p_staff, p_actor);
  UPDATE pos_supplier_payments SET payment_date = least(payment_date, v_at) WHERE id = p_payment_id;
  RETURN v || jsonb_build_object('duplicate', false);
END $$;

-- ─── Direct purchase ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pos_direct_purchase_offline(
  p_store uuid, p_op uuid, p_id uuid, p_vendor text, p_notes text, p_items jsonb, p_at timestamptz, p_staff uuid, p_actor uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_dp uuid; v_at timestamptz := least(coalesce(p_at, now()), now()); v_total numeric;
BEGIN
  IF NOT pos_op_once(p_store, p_op) THEN RETURN jsonb_build_object('duplicate', true); END IF;
  PERFORM set_config('blink.client_id_pos_direct_purchases', p_id::text, true);
  v_dp := pos_direct_purchase_create(p_store, p_vendor, p_notes, p_items, p_staff, p_actor);
  UPDATE pos_direct_purchases SET purchase_date = least(purchase_date, v_at) WHERE id = v_dp RETURNING total_cost INTO v_total;
  UPDATE pos_stock_batches SET received_at = least(received_at, v_at), created_at = least(created_at, v_at)
   WHERE source = 'direct_purchase' AND source_id = v_dp AND created_at >= now();
  UPDATE pos_stock_movements SET created_at = least(created_at, v_at) WHERE ref_type = 'direct_purchase' AND ref_id = v_dp AND created_at >= now();
  UPDATE pos_purchase_price_history SET purchase_date = least(purchase_date, v_at)
   WHERE direct_purchase_item_id IN (SELECT id FROM pos_direct_purchase_items WHERE direct_purchase_id = v_dp);
  RETURN jsonb_build_object('purchase_id', v_dp, 'total', v_total, 'duplicate', false);
END $$;

-- ─── Purchase order: create (optionally received now, optionally paid) ─
CREATE OR REPLACE FUNCTION public.pos_po_create_offline(
  p_store uuid, p_op uuid, p_po_id uuid, p_supplier uuid, p_at timestamptz, p_expected timestamptz, p_notes text,
  p_items jsonb, p_receive_now boolean, p_payment jsonb, p_staff uuid, p_actor uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_po uuid; v_at timestamptz := least(coalesce(p_at, now()), now()); v_total numeric; v_balance numeric;
BEGIN
  IF NOT pos_op_once(p_store, p_op) THEN RETURN jsonb_build_object('duplicate', true); END IF;
  PERFORM set_config('blink.client_id_pos_purchase_orders', p_po_id::text, true);
  IF p_receive_now THEN
    v_po := pos_purchase_order_create_received(p_store, p_supplier, p_expected, p_notes, p_items, p_payment, p_staff, p_actor);
  ELSE
    v_po := pos_purchase_order_create(p_store, p_supplier, p_expected, p_notes, p_items, p_staff, p_actor);
  END IF;
  UPDATE pos_purchase_orders SET order_date = least(order_date, v_at) WHERE id = v_po RETURNING total_cost INTO v_total;
  UPDATE pos_purchase_price_history SET purchase_date = least(purchase_date, v_at)
   WHERE purchase_order_item_id IN (SELECT id FROM pos_purchase_order_items WHERE purchase_order_id = v_po);
  IF p_receive_now THEN
    UPDATE pos_stock_batches SET received_at = least(received_at, v_at), created_at = least(created_at, v_at)
     WHERE source = 'purchase_order' AND source_id = v_po AND created_at >= now();
    UPDATE pos_stock_movements SET created_at = least(created_at, v_at) WHERE ref_type = 'purchase_order' AND ref_id = v_po AND created_at >= now();
    UPDATE pos_supplier_payments SET payment_date = least(payment_date, v_at)
     WHERE store_id = p_store AND supplier_id = p_supplier AND created_at >= now();
  END IF;
  SELECT balance INTO v_balance FROM pos_suppliers WHERE id = p_supplier;
  RETURN jsonb_build_object('po_id', v_po, 'total', v_total, 'balance', v_balance, 'duplicate', false);
END $$;

-- ─── Purchase order: receive. Lines name an item_id OR a product_id (a till that made the order
--     offline does not know the server's item ids) ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.pos_po_receive_offline(
  p_store uuid, p_op uuid, p_po uuid, p_lines jsonb, p_at timestamptz
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_at timestamptz := least(coalesce(p_at, now()), now()); v_lines jsonb; v_res jsonb; v_balance numeric;
BEGIN
  IF NOT pos_op_once(p_store, p_op) THEN RETURN jsonb_build_object('duplicate', true); END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'item_id', coalesce(nullif(l->>'item_id', '')::uuid,
                      (SELECT i.id FROM pos_purchase_order_items i
                        WHERE i.purchase_order_id = p_po AND i.store_id = p_store AND i.product_id = nullif(l->>'product_id', '')::uuid
                          AND i.received_quantity < i.quantity ORDER BY i.created_at, i.id LIMIT 1)),
           'received_now', l->'received_now', 'expiry_date', l->'expiry_date')), '[]'::jsonb)
    INTO v_lines FROM jsonb_array_elements(p_lines) l;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_lines) e WHERE e->>'item_id' IS NULL) THEN RAISE EXCEPTION 'code:item_not_found'; END IF;
  v_res := pos_purchase_order_receive(p_store, p_po, v_lines);
  UPDATE pos_stock_batches SET received_at = least(received_at, v_at), created_at = least(created_at, v_at)
   WHERE source = 'purchase_order' AND source_id = p_po AND created_at >= now();
  UPDATE pos_stock_movements SET created_at = least(created_at, v_at) WHERE ref_type = 'purchase_order' AND ref_id = p_po AND created_at >= now();
  UPDATE pos_purchase_price_history SET purchase_date = least(purchase_date, v_at)
   WHERE purchase_order_item_id IN (SELECT id FROM pos_purchase_order_items WHERE purchase_order_id = p_po) AND purchase_date >= now();
  SELECT s.balance INTO v_balance FROM pos_suppliers s JOIN pos_purchase_orders o ON o.supplier_id = s.id WHERE o.id = p_po;
  RETURN v_res || jsonb_build_object('balance', v_balance, 'duplicate', false);
END $$;

REVOKE EXECUTE ON FUNCTION public.pos_supplier_payment_offline(uuid, uuid, uuid, uuid, numeric, text, timestamptz, uuid, uuid),
  public.pos_direct_purchase_offline(uuid, uuid, uuid, text, text, jsonb, timestamptz, uuid, uuid),
  public.pos_po_create_offline(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, jsonb, boolean, jsonb, uuid, uuid),
  public.pos_po_receive_offline(uuid, uuid, uuid, jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_supplier_payment_offline(uuid, uuid, uuid, uuid, numeric, text, timestamptz, uuid, uuid),
  public.pos_direct_purchase_offline(uuid, uuid, uuid, text, text, jsonb, timestamptz, uuid, uuid),
  public.pos_po_create_offline(uuid, uuid, uuid, uuid, timestamptz, timestamptz, text, jsonb, boolean, jsonb, uuid, uuid),
  public.pos_po_receive_offline(uuid, uuid, uuid, jsonb, timestamptz) TO service_role;

NOTIFY pgrst, 'reload schema';
```

- [ ] **Step 4: Run, expect every `ok:` line**

```bash
scripts/scratch-db.sh apply supabase/migrations/20261208120000_pos_offline_stock.sql   # 3A first, if the scratch DB was reset
scripts/scratch-db.sh apply supabase/migrations/20261208130000_pos_offline_suppliers.sql
scripts/scratch-db.sh apply supabase/migrations/20261208130000_pos_offline_suppliers.sql   # idempotent
scripts/scratch-db.sh psql -f scripts/sql/pos-offline-suppliers-scenarios.sql 2>&1 | grep -E "ok:|FAILED|ERROR"
```
Expected: 21 `ok:` lines, no `FAILED`, no `ERROR`. If scenario 8's balance differs, recompute: after s5 the balance is 290 (−30 + 320); the order adds 5 × 90 = 450 and the partial payment takes 100. If `pos_purchase_price_history` has no `purchase_date` column in the scratch schema, read `20261129120000_blink_pos.sql` (the live receive function updates it, so it exists).

- [ ] **Step 5: Commit**

```bash
npm run typecheck
git add -A && git commit -m "feat(pos-sync): dated purchases and payments with the till's ids (migration + scenarios)"
```

---

## Task B2: Supplier and payment operations (SERVER, test first)

**Files:**
- Create: `src/lib/pos-sync-suppliers.ts`, `src/lib/pos-sync-suppliers.test.ts`
- Modify: `src/routes/pos/suppliers/crud.ts` (`export` on `toColumns`), `src/lib/pos-sync-handlers.ts`, `src/lib/pos-sync-conflicts.ts`, `src/routes/pos/sync/index.ts`

- [ ] **Step 1: Failing tests** — `src/lib/pos-sync-suppliers.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findSameName,
  paymentCreatePayload,
  paymentDeletePayload,
  paymentUpdatePayload,
  overpaidIssue,
  supplierCreatePayload,
  supplierDeletePayload,
  supplierFieldValues,
  supplierUpdatePayload,
} from "./pos-sync-suppliers";

const id = "d0000000-0000-4000-8000-000000000001";
const pid = "f2000000-0000-4000-8000-000000000001";

describe("supplier payloads", () => {
  it("create needs a client id, a name and a phone", () => {
    assert.equal(supplierCreatePayload.safeParse({ supplier_id: id, name: "Acme", phone: "0550" }).success, true);
    assert.equal(supplierCreatePayload.safeParse({ supplier_id: id, name: "Acme" }).success, false);
  });
  it("update carries what the till saw; the balance can never be sent", () => {
    assert.equal(supplierUpdatePayload.safeParse({ supplier_id: id, base: { phone: "1" }, changes: { phone: "2" } }).success, true);
    assert.equal(supplierUpdatePayload.safeParse({ supplier_id: id, base: {}, changes: { balance: 0 } }).success, false);
    assert.equal(supplierUpdatePayload.safeParse({ supplier_id: id, base: {}, changes: {} }).success, false);
    assert.equal(supplierDeletePayload.safeParse({ supplier_id: id, base: { name: "Acme" } }).success, true);
  });
  it("payments: positive amount, client id", () => {
    assert.equal(paymentCreatePayload.safeParse({ payment_id: pid, supplier_id: id, amount: 30 }).success, true);
    assert.equal(paymentCreatePayload.safeParse({ payment_id: pid, supplier_id: id, amount: 0 }).success, false);
    assert.equal(paymentUpdatePayload.safeParse({ payment_id: pid, amount: 10, notes: null }).success, true);
    assert.equal(paymentDeletePayload.safeParse({ payment_id: pid }).success, true);
  });
});

describe("supplier rules", () => {
  it("reads a row the way the till compares it", () => {
    const v = supplierFieldValues({ name: "Acme", contact_name: null, email: "", phone: "0550", status: "active", contract_start_date: "2026-01-02T00:00:00+00:00", monthly_supply_quota: "100.00", quality_rating: 4, balance: "70" });
    assert.equal(v.name, "Acme");
    assert.equal(v.contract_start_date, "2026-01-02");
    assert.equal(v.monthly_supply_quota, 100);
    assert.equal("balance" in v, false);
  });
  it("finds a supplier with the same name, ignoring case and spaces", () => {
    assert.equal(findSameName([{ id: "x", name: "Acme  Foods" }, { id: "y", name: "Other" }], " acme foods ")?.id, "x");
    assert.equal(findSameName([{ id: "x", name: "Acme" }], "Acmé"), undefined);
  });
  it("flags a balance that went below zero", () => {
    assert.deepEqual(overpaidIssue("Acme", -30, "s1")!.details, { entity_id: "s1", name: "Acme", balance: -30 });
    assert.equal(overpaidIssue("Acme", 0, "s1"), null);
  });
});
```
- [ ] **Step 2: Run, expect failure; implement** — `src/lib/pos-sync-suppliers.ts`

```ts
// Blink POS offline sync — supplier and supplier-payment operations: payloads and pure rules.
import { z } from "zod";
import { dateOnly } from "./pos-catalog";
import type { OpIssue } from "./pos-sync";
import { posSupplierBody, posSupplierPatch } from "../validators/pos-suppliers";

const uuid = z.string().uuid();

export const SUPPLIER_FIELDS = [
  "name", "contact_name", "email", "phone", "address", "tax_id", "category", "payment_terms", "delivery_schedule", "communication_channel",
  "status", "logo_url", "contract_start_date", "contract_end_date", "monthly_supply_quota", "quality_rating", "notes",
] as const;
export type SupplierField = (typeof SUPPLIER_FIELDS)[number];
const baseFields = z.object(Object.fromEntries(SUPPLIER_FIELDS.map((f) => [f, z.unknown()])) as Record<SupplierField, z.ZodUnknown>).partial().strict();

export const supplierCreatePayload = posSupplierBody.extend({ supplier_id: uuid });
export const supplierUpdatePayload = z
  .object({ supplier_id: uuid, base: baseFields, changes: posSupplierPatch.strict().refine((c) => Object.keys(c).length > 0, "Nothing to change.") })
  .strict();
export const supplierDeletePayload = z.object({ supplier_id: uuid, base: baseFields }).strict();

export const paymentCreatePayload = z.object({ payment_id: uuid, supplier_id: uuid, amount: z.number().positive().max(999_999_999), notes: z.string().max(1000).nullish() }).strict();
export const paymentUpdatePayload = z.object({ payment_id: uuid, amount: z.number().positive().max(999_999_999), notes: z.string().max(1000).nullish() }).strict();
export const paymentDeletePayload = z.object({ payment_id: uuid }).strict();

/** A pos_suppliers row as the editable fields, ready to compare with what a till sent. The balance is never one of them. */
export function supplierFieldValues(row: any): Record<SupplierField, unknown> {
  const nn = (v: unknown) => (v == null ? null : Number(v));
  return {
    name: row.name, contact_name: row.contact_name ?? null, email: row.email ?? null, phone: row.phone, address: row.address ?? null, tax_id: row.tax_id ?? null,
    category: row.category ?? null, payment_terms: row.payment_terms ?? null, delivery_schedule: row.delivery_schedule ?? null,
    communication_channel: row.communication_channel ?? null, status: row.status, logo_url: row.logo_url ?? null,
    contract_start_date: dateOnly(row.contract_start_date), contract_end_date: dateOnly(row.contract_end_date),
    monthly_supply_quota: nn(row.monthly_supply_quota), quality_rating: nn(row.quality_rating), notes: row.notes ?? null,
  };
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
/** The existing supplier a new one duplicates (same name, ignoring case and extra spaces). */
export const findSameName = <T extends { id: string; name: string }>(existing: T[], name: string): T | undefined => existing.find((s) => norm(s.name) === norm(name));

/** Paying more than is owed leaves a negative balance: recorded, and shown to the owner. */
export function overpaidIssue(name: string, balance: number, supplierId: string): OpIssue | null {
  return balance < 0 ? { kind: "supplier_overpaid", severity: "review", details: { entity_id: supplierId, name, balance } } : null;
}
```
(`posSupplierPatch` is `posSupplierBody.partial()`; `.strict()` on a partial object is valid zod.)

`routes/pos/suppliers/crud.ts`: change `function toColumns` to `export function toColumns`.

- [ ] **Step 3: Handlers** — `src/lib/pos-sync-handlers.ts`. Imports:
```ts
import { toColumns } from "../routes/pos/suppliers/crud";
import { mapPurchaseError } from "./pos-purchases";
import {
  findSameName, overpaidIssue, paymentCreatePayload, paymentDeletePayload, paymentUpdatePayload, SUPPLIER_FIELDS, supplierCreatePayload,
  supplierDeletePayload, supplierFieldValues, supplierUpdatePayload,
} from "./pos-sync-suppliers";
```
Handlers (suppliers and purchases are open to every role, as online `gate()`):
```ts
  /** A supplier made on a till. Same name as an existing one: merged into it (alias + info). */
  "supplier.create": async (ctx, payload) => {
    const parsed = supplierCreatePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "supplier.create", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid supplier.");
    const { supplier_id, ...body } = parsed.data;
    const { data: all, error } = await supabaseAdmin.from("pos_suppliers").select("id, name").eq("store_id", ctx.storeId);
    if (error) throw new Error(error.message);
    if ((all ?? []).some((s) => s.id === supplier_id)) return { status: "applied", result: { supplier_id, duplicate: true } };
    const hit = findSameName((all ?? []) as { id: string; name: string }[], body.name);
    if (hit) {
      await ctx.aliases.record("supplier", supplier_id, hit.id, ctx.opId);
      return { status: "applied", result: { supplier_id: hit.id, merged: true }, issues: [{ kind: "supplier_merged", severity: "info", details: { name: body.name, existing_name: hit.name, entity_id: hit.id } }] };
    }
    const ins = await supabaseAdmin.from("pos_suppliers").insert({ ...toColumns(body), id: supplier_id, store_id: ctx.storeId }).select("id").single();
    if (ins.error || !ins.data) return rejectWithIssue(ctx.opId, "supplier.create", "create_failed", "The supplier could not be saved.", { name: body.name });
    return { status: "applied", result: { supplier_id } };
  },

  "supplier.update": async (ctx, payload) => {
    const parsed = supplierUpdatePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "supplier.update", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid edit.");
    const id = await ctx.aliases.resolve(parsed.data.supplier_id);
    const { data: row } = await supabaseAdmin.from("pos_suppliers").select("*").eq("id", id).eq("store_id", ctx.storeId).maybeSingle();
    if (!row) return rejectWithIssue(ctx.opId, "supplier.update", "supplier_not_found", "The supplier was deleted before this edit arrived.", { entity_id: id });
    const split = splitEdit(SUPPLIER_FIELDS, supplierFieldValues(row), parsed.data.base, parsed.data.changes);
    if (Object.keys(split.apply).length) {
      const { error } = await supabaseAdmin.from("pos_suppliers").update(toColumns(split.apply as Record<string, unknown>)).eq("id", id).eq("store_id", ctx.storeId);
      if (error) return rejectWithIssue(ctx.opId, "supplier.update", "update_failed", "The supplier could not be saved.", { entity_id: id, name: row.name });
    }
    return conflictOutcome("supplier", { id, title: row.name }, split.conflicts, [...Object.keys(split.apply), ...split.same]);
  },

  /** Delete only when nothing the till knew changed and no order / part purchase uses the supplier. */
  "supplier.delete": async (ctx, payload) => {
    const parsed = supplierDeletePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "supplier.delete", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid delete.");
    const id = await ctx.aliases.resolve(parsed.data.supplier_id);
    const { data: row } = await supabaseAdmin.from("pos_suppliers").select("*").eq("id", id).eq("store_id", ctx.storeId).maybeSingle();
    if (!row) return { status: "applied", result: { already_gone: true } };
    const same = unchangedSince(SUPPLIER_FIELDS, supplierFieldValues(row), parsed.data.base);
    if (!same.ok) return rejectWithIssue(ctx.opId, "supplier.delete", "changed_since", "The supplier was changed by someone else, so it was not deleted.", { entity: "supplier", entity_id: id, title: row.name, fields: same.fields });
    const { error } = await supabaseAdmin.from("pos_suppliers").delete().eq("id", id).eq("store_id", ctx.storeId);
    if (error) {
      if (error.code === "23503") return rejectWithIssue(ctx.opId, "supplier.delete", "supplier_in_use", "This supplier has purchase orders, so it cannot be deleted.", { entity_id: id, title: row.name });
      throw new Error(error.message);
    }
    return { status: "applied", result: { deleted: id } };
  },

  "supplier.payment.create": async (ctx, payload) => {
    const parsed = paymentCreatePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "supplier.payment.create", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid payment.");
    const p = parsed.data;
    const supplierId = await ctx.aliases.resolve(p.supplier_id);
    const { data, error } = await supabaseAdmin.rpc("pos_supplier_payment_offline", {
      p_store: ctx.storeId, p_op: ctx.opId, p_payment_id: p.payment_id, p_supplier: supplierId, p_amount: p.amount, p_notes: p.notes ?? null,
      p_at: ctx.occurredAt, p_staff: ctx.staffId, p_actor: ctx.actorUserId,
    });
    if (error || !data) {
      const refused = rpcRefusal(ctx.opId, "supplier.payment.create", error?.message, { entity_id: supplierId });
      if (refused) return refused;
      throw new Error(error?.message ?? "pos_supplier_payment_offline returned nothing");
    }
    const res = data as { duplicate: boolean; balance?: number };
    if (res.duplicate) return { status: "applied", result: { duplicate: true } };
    const issue = overpaidIssue("", Number(res.balance ?? 0), supplierId);
    return { status: issue ? "review" : "applied", result: { balance: res.balance }, issues: issue ? [issue] : [] };
  },

  /** An edit of a payment is an absolute amount, applied under the supplier lock by the live function: repeat-safe. */
  "supplier.payment.update": async (ctx, payload) => {
    const parsed = paymentUpdatePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "supplier.payment.update", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid payment.");
    const p = parsed.data;
    const { data: pay } = await supabaseAdmin.from("pos_supplier_payments").select("supplier_id").eq("id", p.payment_id).eq("store_id", ctx.storeId).maybeSingle();
    if (!pay) return rejectWithIssue(ctx.opId, "supplier.payment.update", "payment_not_found", "The payment was deleted before this edit arrived.", { entity_id: p.payment_id });
    const { data, error } = await supabaseAdmin.rpc("pos_supplier_payment_save", {
      p_store_id: ctx.storeId, p_supplier_id: pay.supplier_id, p_payment_id: p.payment_id, p_amount: p.amount, p_notes: p.notes ?? null, p_staff_id: ctx.staffId, p_actor: ctx.actorUserId,
    });
    if (error || !data) {
      const refused = rpcRefusal(ctx.opId, "supplier.payment.update", error?.message, { entity_id: p.payment_id });
      if (refused) return refused;
      throw new Error(error?.message ?? "pos_supplier_payment_save returned nothing");
    }
    const issue = overpaidIssue("", Number((data as { balance: number }).balance), pay.supplier_id as string);
    return { status: issue ? "review" : "applied", result: { balance: (data as { balance: number }).balance }, issues: issue ? [issue] : [] };
  },

  "supplier.payment.delete": async (ctx, payload) => {
    const parsed = paymentDeletePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "supplier.payment.delete", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid delete.");
    const { error } = await supabaseAdmin.rpc("pos_supplier_payment_delete", { p_store_id: ctx.storeId, p_payment_id: parsed.data.payment_id });
    if (error) {
      if (/code:payment_not_found/.test(error.message)) return { status: "applied", result: { already_gone: true } };
      const refused = rpcRefusal(ctx.opId, "supplier.payment.delete", error.message, {});
      if (refused) return refused;
      throw new Error(error.message);
    }
    return { status: "applied", result: { deleted: parsed.data.payment_id } };
  },
```
`rpcRefusal` is defined in Task B3's `pos-sync-purchases.ts` (import it: `import { rpcRefusal } from "./pos-sync-purchases";`); to keep B2's tests green on their own, create that file's `rpcRefusal` function in this task and extend it in B3:

`src/lib/pos-sync-purchases.ts` (first version):
```ts
// Blink POS offline sync — purchase / payment operations: refusals from the SQL functions (and, in Task B3, payloads).
import { mapPurchaseError } from "./pos-purchases";
import { rejectWithIssue } from "./pos-sync-catalog";
import type { OpOutcome } from "./pos-sync";

/**
 * A SQL function raised `code:<code>[:<arg>]`: turn the ones we know (and any other `code:` text) into a final refusal
 * with a review item. null = not one of ours: the handler throws and the till retries.
 */
export function rpcRefusal(opId: string, kind: string, message: string | undefined | null, details: Record<string, unknown>): OpOutcome | null {
  const known = mapPurchaseError(message);
  if (known) return rejectWithIssue(opId, kind, known.code, known.message, { ...details, arg: known.arg ?? null });
  const raw = /code:([a-z_]+)(?::(.*))?/.exec(message ?? "");
  if (raw) return rejectWithIssue(opId, kind, raw[1], raw[2] ?? raw[1].replace(/_/g, " "), { ...details, arg: raw[2] ?? null });
  return null;
}
```
and a test in `src/lib/pos-sync-purchases.test.ts`:
```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rpcRefusal } from "./pos-sync-purchases";

describe("rpcRefusal", () => {
  it("turns a live SQL error into a refusal with its group", () => {
    const o = rpcRefusal("op-1", "po.receive", "code:over_receive:Rice", { po_id: "p" })!;
    assert.equal(o.status, "rejected");
    assert.equal(o.code, "over_receive");
    assert.deepEqual(o.result, { group: "op-1" });
    assert.equal(o.issues![0].details.arg, "Rice");
  });
  it("knows codes the message table does not, and leaves anything else to be retried", () => {
    assert.equal(rpcRefusal("op", "k", "code:batch_already_used:Some of this purchase was already sold", {})!.code, "batch_already_used");
    assert.equal(rpcRefusal("op", "k", "connection reset", {}), null);
  });
});
```
Keep-mine for suppliers: in `pos-sync-conflicts.ts` add
```ts
import { supabaseAdmin } from "./supabase";
import { toColumns } from "../routes/pos/suppliers/crud";

export async function keepMineSupplier(storeId: string, supplierId: string, values: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabaseAdmin.from("pos_suppliers").update(toColumns(values)).eq("id", supplierId).eq("store_id", storeId).select("id").maybeSingle();
  if (error) return { ok: false, error: "The supplier could not be saved." };
  return data ? { ok: true } : { ok: false, error: "The supplier no longer exists." };
}
```
and in the route (Task A6) replace the line `const done = mine.entity === "product" ? … : { ok: false as const, error: "Not supported yet." };` with
```ts
    const done = mine.entity === "product" ? await keepMineProduct(storeId, c.get("userId"), mine.entityId, mine.values) : await keepMineSupplier(storeId, mine.entityId, mine.values);
```
- [ ] **Step 4: Verify and commit**

```bash
npx tsx --test src/lib/pos-sync-suppliers.test.ts src/lib/pos-sync-purchases.test.ts && npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): supplier and supplier payment operations"
```

---

## Task B3: Purchase order and direct purchase operations (SERVER, test first)

**Files:**
- Modify: `src/lib/pos-sync-purchases.ts` (+ test), `src/lib/pos-sync-handlers.ts`

- [ ] **Step 1: Failing tests** — add to `src/lib/pos-sync-purchases.test.ts`:

```ts
import { directCreatePayload, directDeletePayload, poCreatePayload, poDeletePayload, poReceivePayload, receiveRefusalText } from "./pos-sync-purchases";

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("purchase payloads", () => {
  it("po.create: client id, supplier, lines; a payment only with receive_now", () => {
    const ok = poCreatePayload.safeParse({ po_id: u(1), supplier_id: u(2), items: [{ product_id: u(3), quantity: 10, cost_price: 80 }], receive_now: true, payment: { mode: "partial", amount: 100 } });
    assert.equal(ok.success, true);
    assert.equal(poCreatePayload.safeParse({ po_id: u(1), supplier_id: u(2), items: [] }).success, false);
    assert.equal(poCreatePayload.safeParse({ po_id: u(1), supplier_id: u(2), items: [{ product_id: u(3), quantity: 1, cost_price: 1 }], payment: { mode: "full" } }).success, false);
  });
  it("po.receive names lines by product", () => {
    assert.equal(poReceivePayload.safeParse({ po_id: u(1), lines: [{ product_id: u(3), received_now: 4, expiry_date: "2026-12-30" }] }).success, true);
    assert.equal(poReceivePayload.safeParse({ po_id: u(1), lines: [{ product_id: u(3), received_now: 0 }] }).success, false);
  });
  it("direct purchase and deletes", () => {
    assert.equal(directCreatePayload.safeParse({ purchase_id: u(1), vendor_name: "Corner shop", items: [{ product_id: u(3), quantity: 6, cost_price: 150, new_pos_price: 190 }] }).success, true);
    assert.equal(directDeletePayload.safeParse({ purchase_id: u(1) }).success, true);
    assert.equal(poDeletePayload.safeParse({ po_id: u(1) }).success, true);
  });
  it("explains an over-receipt as a possible double delivery", () => {
    assert.match(receiveRefusalText("over_receive", "Rice"), /Rice/);
    assert.equal(receiveRefusalText("po_cancelled", null), "po_cancelled");
  });
});
```
- [ ] **Step 2: Implement** — append to `src/lib/pos-sync-purchases.ts`:

```ts
import { z } from "zod";

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.number().min(0).max(999_999_999);
const qty = z.number().positive().max(999_999_999);
const poLine = z.object({ product_id: uuid, quantity: qty, cost_price: money }).strict();

export const poCreatePayload = z
  .object({
    po_id: uuid,
    supplier_id: uuid,
    expected_delivery_date: z.string().nullish(),
    notes: z.string().max(2000).nullish(),
    items: z.array(poLine).min(1).max(500),
    receive_now: z.boolean().optional(),
    payment: z.object({ mode: z.enum(["full", "partial", "credit"]), amount: qty.optional() }).strict().optional(),
  })
  .strict()
  .refine((v) => !v.payment || v.receive_now, { message: "A payment can only be recorded when the order is received now." });

export const poReceivePayload = z
  .object({ po_id: uuid, lines: z.array(z.object({ product_id: uuid, received_now: qty, expiry_date: day.optional() }).strict()).min(1).max(500) })
  .strict();
export const poDeletePayload = z.object({ po_id: uuid }).strict();
export const directCreatePayload = z
  .object({
    purchase_id: uuid,
    vendor_name: z.string().trim().max(200).nullish(),
    notes: z.string().max(2000).nullish(),
    items: z.array(poLine.extend({ new_pos_price: z.number().positive().optional(), expiry_date: day.optional() }).strict()).min(1).max(500),
  })
  .strict();
export const directDeletePayload = z.object({ purchase_id: uuid }).strict();

/** The words of a refused receipt, for the owner's list. An over-receipt usually means two tills booked the same delivery. */
export function receiveRefusalText(code: string, arg: string | null): string {
  if (code === "over_receive") return `More was received than ordered${arg ? ` for ${arg}` : ""}. Another till may have booked the same delivery: check the stock.`;
  return code;
}
```
(`rpcRefusal` already uses `rejectWithIssue`; keep the `import { z } from "zod"` at the top of the file.)

- [ ] **Step 3: Handlers** — `src/lib/pos-sync-handlers.ts`: imports `directCreatePayload, directDeletePayload, poCreatePayload, poDeletePayload, poReceivePayload, rpcRefusal, receiveRefusalText` from `./pos-sync-purchases`, `paymentArg, paymentProblem` from `./pos-purchase-lookup`, `orderTotal` from `./pos-purchases`. Add:

```ts
  /** A purchase order made on a till; optionally received now and paid, in one transaction (the online "received now"). */
  "po.create": async (ctx, payload) => {
    const parsed = poCreatePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "po.create", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid order.");
    const p = parsed.data;
    if (p.receive_now && paymentProblem(p.payment, orderTotal(p.items))) return rejectWithIssue(ctx.opId, "po.create", "invalid_amount", "Amount must be positive and not more than the order total.");
    const supplierId = await ctx.aliases.resolve(p.supplier_id);
    const items = await Promise.all(p.items.map(async (i) => ({ ...i, product_id: await ctx.aliases.resolve(i.product_id) })));
    const { data, error } = await supabaseAdmin.rpc("pos_po_create_offline", {
      p_store: ctx.storeId, p_op: ctx.opId, p_po_id: p.po_id, p_supplier: supplierId, p_at: ctx.occurredAt,
      p_expected: p.expected_delivery_date ? new Date(p.expected_delivery_date).toISOString() : null, p_notes: p.notes ?? null, p_items: items,
      p_receive_now: !!p.receive_now, p_payment: p.receive_now ? paymentArg(p.payment) : null, p_staff: ctx.staffId, p_actor: ctx.actorUserId,
    });
    if (error || !data) {
      const refused = rpcRefusal(ctx.opId, "po.create", error?.message, { entity_id: p.po_id, supplier_id: supplierId });
      if (refused) return refused;
      throw new Error(error?.message ?? "pos_po_create_offline returned nothing");
    }
    const res = data as { duplicate: boolean; balance?: number };
    if (res.duplicate) return { status: "applied", result: { duplicate: true } };
    const issue = p.receive_now ? overpaidIssue("", Number(res.balance ?? 0), supplierId) : null;
    return { status: issue ? "review" : "applied", result: { po_id: p.po_id, balance: res.balance }, issues: issue ? [issue] : [] };
  },

  /** Stock received is a fact: a new batch dated when it arrived. Refused (and listed) only when the order cannot take it. */
  "po.receive": async (ctx, payload) => {
    const parsed = poReceivePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "po.receive", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid receipt.");
    const p = parsed.data;
    const lines = await Promise.all(p.lines.map(async (l) => ({ ...l, product_id: await ctx.aliases.resolve(l.product_id) })));
    const { data, error } = await supabaseAdmin.rpc("pos_po_receive_offline", { p_store: ctx.storeId, p_op: ctx.opId, p_po: p.po_id, p_lines: lines, p_at: ctx.occurredAt });
    if (error || !data) {
      const refused = rpcRefusal(ctx.opId, "po.receive", error?.message, { entity_id: p.po_id });
      if (refused) {
        const d = refused.issues?.[0]?.details;
        if (d) d.error = receiveRefusalText(String(d.code), (d.arg as string | null) ?? null);
        return refused;
      }
      throw new Error(error?.message ?? "pos_po_receive_offline returned nothing");
    }
    const res = data as { duplicate: boolean; balance?: number };
    return { status: "applied", result: res.duplicate ? { duplicate: true } : { balance: res.balance } };
  },

  "po.delete": async (ctx, payload) => {
    const parsed = poDeletePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "po.delete", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid delete.");
    const { error } = await supabaseAdmin.rpc("pos_purchase_order_delete", { p_store_id: ctx.storeId, p_po_id: parsed.data.po_id });
    if (error) {
      if (/code:po_not_found/.test(error.message)) return { status: "applied", result: { already_gone: true } };
      const refused = rpcRefusal(ctx.opId, "po.delete", error.message, { entity_id: parsed.data.po_id });
      if (refused) return refused;
      throw new Error(error.message);
    }
    return { status: "applied", result: { deleted: parsed.data.po_id } };
  },

  "directPurchase.create": async (ctx, payload) => {
    const parsed = directCreatePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "directPurchase.create", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid purchase.");
    const p = parsed.data;
    const items = await Promise.all(p.items.map(async (i) => ({ ...i, product_id: await ctx.aliases.resolve(i.product_id) })));
    const { data, error } = await supabaseAdmin.rpc("pos_direct_purchase_offline", {
      p_store: ctx.storeId, p_op: ctx.opId, p_id: p.purchase_id, p_vendor: p.vendor_name ?? null, p_notes: p.notes ?? null, p_items: items,
      p_at: ctx.occurredAt, p_staff: ctx.staffId, p_actor: ctx.actorUserId,
    });
    if (error || !data) {
      const refused = rpcRefusal(ctx.opId, "directPurchase.create", error?.message, { entity_id: p.purchase_id });
      if (refused) return refused;
      throw new Error(error?.message ?? "pos_direct_purchase_offline returned nothing");
    }
    return { status: "applied", result: { purchase_id: p.purchase_id } };
  },

  /** Undoing a purchase only works while its stock is still on the shelf (the live function checks). Otherwise refused and listed. */
  "directPurchase.delete": async (ctx, payload) => {
    const parsed = directDeletePayload.safeParse(payload);
    if (!parsed.success) return rejectWithIssue(ctx.opId, "directPurchase.delete", "invalid_payload", parsed.error.issues[0]?.message ?? "Invalid delete.");
    const { data, error } = await supabaseAdmin.rpc("pos_direct_purchase_delete", { p_store_id: ctx.storeId, p_id: parsed.data.purchase_id });
    if (error) {
      if (/code:purchase_not_found/.test(error.message)) return { status: "applied", result: { already_gone: true } };
      const refused = rpcRefusal(ctx.opId, "directPurchase.delete", error.message, { entity_id: parsed.data.purchase_id });
      if (refused) return refused;
      throw new Error(error.message);
    }
    // Reversing the stock-in lowers stock: same alert path as a sale.
    await notifyLowStock(ctx.storeId, ((data ?? []) as { product_id: string; before: number }[]).map((x) => ({ productId: x.product_id, before: Number(x.before) })));
    return { status: "applied", result: { deleted: parsed.data.purchase_id } };
  },
```
`pos_purchase_order_delete` is called with `p_store_id, p_po_id` exactly as the route does.

- [ ] **Step 4: Verify and commit**

```bash
npx tsx --test src/lib/pos-sync-purchases.test.ts && npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): purchase order and direct purchase operations"
```

---

## Task B4: Pull the supplier tables (SERVER, test first)

**Files:**
- Modify: `src/lib/pos-sync-pull.ts`, `src/lib/pos-sync-pull.test.ts`

- [ ] **Step 1: Failing test** — add to `pos-sync-pull.test.ts`:
```ts
it("copies the supplier tables to every role, each with its deletes", () => {
  const wanted: Record<string, string> = {
    suppliers: "pos_suppliers", supplier_payments: "pos_supplier_payments", supplier_credits: "pos_supplier_credits",
    purchase_orders: "pos_purchase_orders", direct_purchases: "pos_direct_purchases",
  };
  for (const [name, tomb] of Object.entries(wanted)) {
    const t = PULL_TABLES.find((x) => x.name === name);
    assert.ok(t, name);
    assert.equal(t!.tombstones, tomb);
    assert.equal(t!.restricted, undefined, `${name} is what the online endpoints give every role`);
  }
});
```
- [ ] **Step 2: Implement** — in `pos-sync-pull.ts` add, above `PULL_TABLES`:
```ts
/** A table pulled by `updated_at`, paged by id, with its deletes. Rows are sent as stored (the till maps them). */
function deltaTable(name: string, table: string, select = "*"): PullTable {
  return {
    name,
    tombstones: table,
    async load({ storeId, since, after }) {
      let q = supabaseAdmin.from(table).select(select).eq("store_id", storeId);
      if (since) q = q.gte("updated_at", since);
      if (after) q = q.gt("id", after);
      const { data, error } = await q.order("id").limit(PULL_PAGE);
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as Record<string, unknown>[];
    },
  };
}
```
and append to `PULL_TABLES`:
```ts
  // Suppliers and purchases (3B). Every role gets them, as the online endpoints give them (decision 2).
  deltaTable("suppliers", "pos_suppliers"),
  deltaTable("supplier_payments", "pos_supplier_payments"),
  deltaTable("supplier_credits", "pos_supplier_credits"),
  // A receipt always updates the order row (its status), so its updated_at covers its lines.
  deltaTable("purchase_orders", "pos_purchase_orders", "*, items:pos_purchase_order_items(*)"),
  deltaTable("direct_purchases", "pos_direct_purchases", "*, items:pos_direct_purchase_items(*)"),
```
- [ ] **Step 3: Verify and commit**

```bash
npx tsx --test src/lib/pos-sync-pull.test.ts && npm run typecheck && npm test && npm run openapi
git add -A && git commit -m "feat(pos-sync): pull suppliers, payments, credits, purchase orders and direct purchases"
```

**Hand-off to the user after Task B4:** apply `20261208130000_pos_offline_suppliers.sql` (after the 3A one) and deploy the server before Task B12.

---

## Task B5: Local supplier tables v5 and view models (POS, test first)

**Files:**
- Modify: `src/lib/offline/types.ts`, `db.ts`, `op-links.ts`, `pull-apply.ts`, `engine.ts`
- Create: `src/lib/offline/supplier-data.ts`, `__tests__/{db-v5,supplier-data}.test.ts`

- [ ] **Step 1: Tests**

`__tests__/db-v5.test.ts`:
```ts
import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";

describe("local database v5", () => {
  it("has the stage 3B tables", async () => {
    const db = new PosLocalDb("v5-fresh");
    await db.open();
    expect(["suppliers", "supplier_payments", "supplier_credits", "purchase_orders", "direct_purchases"].every((t) => db.tables.some((x) => x.name === t))).toBe(true);
  });
});
```
`__tests__/supplier-data.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import { productOptions, supplierDetail } from "@/lib/offline/supplier-data";
import type { ApiPurchaseOrder, ApiSupplier } from "@/lib/blink/types/suppliers";
import type { LocalProduct, LocalProductCost } from "@/lib/offline/types";

const supplier = { id: "s1", name: "Acme", contact_name: null, email: null, phone: "0550", address: null, tax_id: null, balance: 70, category: null, payment_terms: null, delivery_schedule: null, communication_channel: null, status: "active", logo_url: null, contract_start_date: null, contract_end_date: null, monthly_supply_quota: null, quality_rating: null, notes: null, created_at: "2026-01-01T00:00:00Z", updated_at: "u" } as ApiSupplier;
const po = { id: "po1", supplier_id: "s1", order_date: "2026-12-01T00:00:00Z", expected_delivery_date: null, status: "pending", total_cost: 800, notes: null, items: [{ id: "i1", purchase_order_id: "po1", product_id: "p1", product_title: "Milk", quantity: 10, received_quantity: 0, cost_price: 80 }] } as ApiPurchaseOrder;
const milk: LocalProduct = { id: "p1", title: "Milk", image: "m.jpg", category: "", barcodes: ["111"], price: 110, stock: 8, min_stock: 0, sale_unit: "each", updated_at: "u" };

describe("supplier data", () => {
  it("builds the supplier detail with newest orders and payments first", () => {
    const d = supplierDetail(supplier, [po, { ...po, id: "po2", order_date: "2026-12-05T00:00:00Z" }], [
      { id: "a", supplier_id: "s1", amount: 10, payment_date: "2026-12-01T00:00:00Z", notes: null },
      { id: "b", supplier_id: "s1", amount: 20, payment_date: "2026-12-03T00:00:00Z", notes: null },
    ], []);
    expect(d.name).toBe("Acme");
    expect(d.purchaseOrders.map((p) => p.id)).toEqual(["po2", "po1"]);
    expect(d.payments.map((p) => p.id)).toEqual(["b", "a"]);
    expect(d.balance).toBe(70);
  });
  it("offers products with their cost only to those who hold costs", () => {
    const cost: LocalProductCost = { id: "p1", last_cost: 80, avg_cost: 82, value_at_cost: 1, unknown_qty: 0, next_expiry: null, updated_at: "u" };
    expect(productOptions([milk], [cost], [po], true)[0]).toMatchObject({ id: "p1", name: "Milk", barcode: "111", stock: 8, costPrice: 80, price: 110, unit: "each" });
    // No cost row (a cashier): fall back to the last cost on the order history.
    expect(productOptions([milk], [], [po], false)[0].costPrice).toBe(80);
  });
});
```
- [ ] **Step 2: Implement**

`types.ts`: add `import type { ApiCredit, ApiDirectPurchase, ApiPayment, ApiPurchaseOrder, ApiSupplier } from "@/lib/blink/types/suppliers";` and
```ts
export type LocalSupplier = ApiSupplier;
export type LocalSupplierPayment = ApiPayment & { updated_at?: string };
export type LocalSupplierCredit = ApiCredit & { updated_at?: string };
export type LocalPurchaseOrder = ApiPurchaseOrder & { updated_at?: string };
export type LocalDirectPurchase = ApiDirectPurchase & { updated_at?: string };
```
`db.ts`: fields `suppliers!: Table<LocalSupplier, string>; supplier_payments!: Table<LocalSupplierPayment, string>; supplier_credits!: Table<LocalSupplierCredit, string>; purchase_orders!: Table<LocalPurchaseOrder, string>; direct_purchases!: Table<LocalDirectPurchase, string>;` and
```ts
    // Stage 3B: suppliers and purchases. The upgrade forgets the cursor so these tables are filled by one full pull.
    this.version(5)
      .stores({
        suppliers: "id",
        supplier_payments: "id, supplier_id",
        supplier_credits: "id, supplier_id",
        purchase_orders: "id, supplier_id",
        direct_purchases: "id",
      })
      .upgrade((tx) => tx.table("meta").delete("cursor"));
```
`engine.ts` `pullTables`: add `suppliers: db.suppliers, supplier_payments: db.supplier_payments, supplier_credits: db.supplier_credits, purchase_orders: db.purchase_orders, direct_purchases: db.direct_purchases,`. `pull-apply.ts`: `PROTECTED_TABLES` becomes `new Set(["products", "product_costs", "suppliers", "purchase_orders", "direct_purchases", "supplier_payments"])`, and in `dropProductData`'s caller nothing changes. The `applyAliases` supplier branch already exists.

`src/lib/offline/supplier-data.ts`:
```ts
import {
  toCredit, toDirectPurchase, toPayment, toPurchaseOrder, toSupplier,
  type ApiCredit, type ApiPayment, type ApiPurchaseOrder, type ApiDirectPurchase, type ApiSupplier, type DirectPurchase, type ProductOption, type Supplier, type SupplierWithDetails,
} from "@/lib/blink/types/suppliers";
import type { LocalProduct, LocalProductCost } from "@/lib/offline/types";

export const localToSupplier = (s: ApiSupplier): Supplier => toSupplier(s);
export const localToDirectPurchase = (d: ApiDirectPurchase): DirectPurchase => toDirectPurchase(d);

/** `GET /pos/suppliers/{id}`, from this PC: the supplier with its orders, payments and credits, newest first. */
export function supplierDetail(s: ApiSupplier, orders: ApiPurchaseOrder[], payments: ApiPayment[], credits: ApiCredit[]): SupplierWithDetails {
  return {
    ...toSupplier(s),
    purchaseOrders: orders.map(toPurchaseOrder).sort((a, b) => b.orderDate.getTime() - a.orderDate.getTime()),
    payments: payments.map(toPayment).sort((a, b) => b.paymentDate.getTime() - a.paymentDate.getTime()),
    credits: credits.map(toCredit).sort((a, b) => b.adjustmentDate.getTime() - a.adjustmentDate.getTime()),
  };
}

/** The product picker of the purchase screens. Cost: the cost row (owner / manager), else the last cost in the order history. */
export function productOptions(products: LocalProduct[], costs: LocalProductCost[], orders: ApiPurchaseOrder[], showCost: boolean): ProductOption[] {
  const byCost = new Map(costs.map((c) => [c.id, c.last_cost]));
  const lastFromOrders = new Map<string, { at: string; cost: number }>();
  for (const o of orders) {
    for (const i of o.items) {
      if (!i.product_id) continue;
      const seen = lastFromOrders.get(i.product_id);
      if (!seen || o.order_date > seen.at) lastFromOrders.set(i.product_id, { at: o.order_date, cost: Number(i.cost_price) });
    }
  }
  return products
    .map((p) => ({
      id: p.id, name: p.title, barcode: p.barcodes[0] ?? "", stock: p.stock,
      costPrice: (showCost ? byCost.get(p.id) : null) ?? lastFromOrders.get(p.id)?.cost ?? null,
      price: p.price, unit: p.sale_unit, image: p.image,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
```
`op-links.ts`: add entries (3B):
```ts
  "supplier.create": { creates: (p) => one(p.supplier_id) },
  "supplier.update": { refs: (p) => one(p.supplier_id) },
  "supplier.delete": { refs: (p) => one(p.supplier_id) },
  "supplier.payment.create": { creates: (p) => one(p.payment_id), refs: (p) => one(p.supplier_id) },
  "supplier.payment.update": { refs: (p) => one(p.payment_id) },
  "supplier.payment.delete": { refs: (p) => one(p.payment_id) },
  "po.create": {
    creates: (p) => one(p.po_id),
    refs: (p) => [...one(p.supplier_id), ...(Array.isArray(p.items) ? p.items.flatMap((i: { product_id?: string }) => one(i.product_id)) : [])],
    movements: (p, productId) => (p.receive_now ? (p.items ?? []).filter((i: { product_id: string }) => i.product_id === productId).map((i: { quantity: number }) => ({ qty: i.quantity, reason: "purchase_receive", sub_reason: null, note: null })) : []),
  },
  "po.receive": {
    refs: (p) => [...one(p.po_id), ...(Array.isArray(p.lines) ? p.lines.flatMap((l: { product_id?: string }) => one(l.product_id)) : [])],
    movements: (p, productId) => (p.lines ?? []).filter((l: { product_id: string }) => l.product_id === productId).map((l: { received_now: number }) => ({ qty: l.received_now, reason: "purchase_receive", sub_reason: null, note: null })),
  },
  "po.delete": { refs: (p) => one(p.po_id) },
  "directPurchase.create": {
    creates: (p) => one(p.purchase_id),
    refs: (p) => (Array.isArray(p.items) ? p.items.flatMap((i: { product_id?: string }) => one(i.product_id)) : []),
    movements: (p, productId) => (p.items ?? []).filter((i: { product_id: string }) => i.product_id === productId).map((i: { quantity: number }) => ({ qty: i.quantity, reason: "direct_purchase", sub_reason: null, note: null })),
  },
  "directPurchase.delete": { refs: (p) => one(p.purchase_id) },
```
- [ ] **Step 3: Verify and commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint
git add -A && git commit -m "feat(offline): local supplier and purchase tables v5 and view models"
```

---

## Task B6: Local writers for suppliers and purchases (POS, test first)

**Files:**
- Create: `src/lib/offline/supplier-ops.ts`, `src/lib/offline/purchase-ops.ts`, `__tests__/{supplier-ops,purchase-ops}.test.ts`

Rules mirrored from SQL: a payment lowers the supplier balance; receiving charges `round2(cost × qty)` per line; created-and-received-now charges the whole order, then a payment lowers it; stock of a received product goes up and its last cost becomes the line's cost; a direct purchase raises stock and (if given) the till price.

- [ ] **Step 1: Failing tests** — `__tests__/purchase-ops.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { revertOps } from "@/lib/offline/op-revert";
import { pendingOps } from "@/lib/offline/outbox";
import { createDirectPurchaseLocal, createPurchaseOrderLocal, deleteDirectPurchaseLocal, deletePurchaseOrderLocal, receivePurchaseOrderLocal } from "@/lib/offline/purchase-ops";
import type { ApiSupplier } from "@/lib/blink/types/suppliers";

let n = 0;
let db: PosLocalDb;
const who = { staffId: null as string | null, role: "owner" as string | null };
const now = () => new Date("2026-12-06T10:00:00.000Z");
const supplier = { id: "s1", name: "Acme", phone: "0550", balance: 100, status: "active", created_at: "c", updated_at: "u" } as ApiSupplier;
beforeEach(async () => {
  db = new PosLocalDb(`purchase-${++n}`);
  await db.suppliers.put(supplier);
  await db.products.put({ id: "p1", title: "Milk", image: "", category: "", barcodes: ["1"], price: 110, stock: 10, min_stock: 0, sale_unit: "each", updated_at: "u" });
});

describe("purchase orders", () => {
  it("creates an order: nothing is charged and no stock moves until it is received", async () => {
    const r = await createPurchaseOrderLocal(db, { supplierId: "s1", items: [{ productId: "p1", quantity: 10, costPrice: 80 }], receiveNow: false }, who, now);
    expect(r.success).toBe(true);
    const id = (r as { id: string }).id;
    expect(await db.purchase_orders.get(id)).toMatchObject({ status: "pending", total_cost: 800, supplier_id: "s1" });
    expect((await db.suppliers.get("s1"))?.balance).toBe(100);
    expect((await db.products.get("p1"))?.stock).toBe(10);
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "po.create", payload: { po_id: id, supplier_id: "s1", items: [{ product_id: "p1", quantity: 10, cost_price: 80 }] } });
  });
  it("received now with a partial payment: stock, last cost, balance and payment follow the SQL", async () => {
    await db.product_costs.put({ id: "p1", last_cost: 70, avg_cost: 70, value_at_cost: 700, unknown_qty: 0, next_expiry: null, updated_at: "u" });
    await createPurchaseOrderLocal(db, { supplierId: "s1", items: [{ productId: "p1", quantity: 5, costPrice: 90 }], receiveNow: true, payment: { mode: "partial", amount: 100 } }, who, now);
    expect((await db.products.get("p1"))?.stock).toBe(15);
    expect((await db.product_costs.get("p1"))?.last_cost).toBe(90);
    expect((await db.suppliers.get("s1"))?.balance).toBe(450); // 100 + 450 - 100
    expect((await db.supplier_payments.toArray())[0]).toMatchObject({ amount: 100, supplier_id: "s1" });
    expect((await db.purchase_orders.toArray())[0]).toMatchObject({ status: "completed" });
    const [op] = await pendingOps(db);
    expect(op.payload).toMatchObject({ receive_now: true, payment: { mode: "partial", amount: 100 } });
    await revertOps(db, [op.opId]);
    expect([(await db.products.get("p1"))?.stock, (await db.suppliers.get("s1"))?.balance, await db.purchase_orders.count(), await db.supplier_payments.count()]).toEqual([10, 100, 0, 0]);
  });
  it("receives by product, charges what arrived, and refuses more than was ordered", async () => {
    const { id } = (await createPurchaseOrderLocal(db, { supplierId: "s1", items: [{ productId: "p1", quantity: 10, costPrice: 80 }], receiveNow: false }, who, now)) as { id: string };
    const po = (await db.purchase_orders.get(id))!;
    const item = po.items[0];
    expect(await receivePurchaseOrderLocal(db, id, [{ itemId: item.id, receivedNow: 11 }], who, now)).toMatchObject({ success: false, code: "over_receive" });
    expect(await receivePurchaseOrderLocal(db, id, [{ itemId: item.id, receivedNow: 4, expiryDate: "2026-12-30" }], who, now)).toMatchObject({ success: true });
    expect(await db.purchase_orders.get(id)).toMatchObject({ status: "partially_received" });
    expect((await db.purchase_orders.get(id))!.items[0].received_quantity).toBe(4);
    expect([(await db.products.get("p1"))?.stock, (await db.suppliers.get("s1"))?.balance]).toEqual([14, 420]);
    const ops = await pendingOps(db);
    expect(ops[1]).toMatchObject({ kind: "po.receive", payload: { po_id: id, lines: [{ product_id: "p1", received_now: 4, expiry_date: "2026-12-30" }] } });
    expect(ops[1].needs).toEqual([ops[0].opId]);
  });
  it("deletes only an untouched pending order", async () => {
    const { id } = (await createPurchaseOrderLocal(db, { supplierId: "s1", items: [{ productId: "p1", quantity: 2, costPrice: 5 }], receiveNow: false }, who, now)) as { id: string };
    const item = (await db.purchase_orders.get(id))!.items[0];
    await receivePurchaseOrderLocal(db, id, [{ itemId: item.id, receivedNow: 1 }], who, now);
    expect(await deletePurchaseOrderLocal(db, id, who, now)).toMatchObject({ success: false, code: "po_has_received" });
  });
});

describe("direct purchases", () => {
  it("raises stock and can set the till price; deleting needs the stock to still be there", async () => {
    const r = (await createDirectPurchaseLocal(db, { storeName: "Corner shop", items: [{ productId: "p1", quantity: 6, costPrice: 150, newPosPrice: 190 }] }, who, now)) as { id: string };
    expect(await db.products.get("p1")).toMatchObject({ stock: 16, price: 190, pos_price: 190 });
    expect(await db.direct_purchases.get(r.id)).toMatchObject({ vendor_name: "Corner shop", total_cost: 900 });
    await db.products.update("p1", { stock: 2 });
    expect(await deleteDirectPurchaseLocal(db, r.id, who, now)).toMatchObject({ success: false, code: "stock_too_low" });
    await db.products.update("p1", { stock: 16 });
    expect(await deleteDirectPurchaseLocal(db, r.id, who, now)).toMatchObject({ success: true });
    expect((await db.products.get("p1"))?.stock).toBe(10);
  });
});
```
`__tests__/supplier-ops.test.ts`:
```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { revertOps } from "@/lib/offline/op-revert";
import { pendingOps } from "@/lib/offline/outbox";
import { createSupplierLocal, deleteSupplierLocal, deletePaymentLocal, savePaymentLocal, updateSupplierLocal, type SupplierForm } from "@/lib/offline/supplier-ops";
import type { ApiSupplier } from "@/lib/blink/types/suppliers";

let n = 0;
let db: PosLocalDb;
const who = { staffId: null as string | null, role: "cashier" as string | null }; // suppliers are open to every role
const now = () => new Date("2026-12-06T10:00:00.000Z");
const supplier = { id: "s1", name: "Acme", contact_name: null, email: null, phone: "0550", balance: 100, status: "active", notes: null, updated_at: "u", created_at: "c" } as ApiSupplier;
const form = (over: Partial<SupplierForm> = {}): SupplierForm => ({ name: "Acme", phone: "0550", status: "ACTIVE", ...over });
beforeEach(async () => {
  db = new PosLocalDb(`supplier-${++n}`);
  await db.suppliers.put(supplier);
});

describe("suppliers", () => {
  it("creates a supplier under its own id", async () => {
    const r = (await createSupplierLocal(db, form({ name: "New", phone: "1", email: "a@b.c" }), who, now)) as { id: string };
    expect(await db.suppliers.get(r.id)).toMatchObject({ name: "New", balance: 0, status: "active" });
    expect((await pendingOps(db))[0]).toMatchObject({ kind: "supplier.create", payload: { supplier_id: r.id, name: "New", phone: "1", email: "a@b.c", status: "active" } });
  });
  it("edits only what changed, with what the till saw", async () => {
    await updateSupplierLocal(db, "s1", form({ phone: "0660", notes: "call first" }), who, now);
    expect((await pendingOps(db))[0].payload).toEqual({ supplier_id: "s1", base: { phone: "0550", notes: null }, changes: { phone: "0660", notes: "call first" } });
    expect(await db.suppliers.get("s1")).toMatchObject({ phone: "0660", notes: "call first" });
  });
  it("refuses to delete a supplier that has orders, as online", async () => {
    await db.purchase_orders.put({ id: "po", supplier_id: "s1", items: [] } as never);
    expect(await deleteSupplierLocal(db, "s1", who, now)).toMatchObject({ success: false, code: "supplier_in_use" });
    await db.purchase_orders.clear();
    expect(await deleteSupplierLocal(db, "s1", who, now)).toMatchObject({ success: true });
    expect(await db.suppliers.count()).toBe(0);
  });
});

describe("payments", () => {
  it("a payment lowers the balance and can be edited and deleted", async () => {
    const r = (await savePaymentLocal(db, { supplierId: "s1", amount: 30, notes: "cash" }, who, now)) as { id: string };
    expect((await db.suppliers.get("s1"))?.balance).toBe(70);
    await savePaymentLocal(db, { supplierId: "s1", paymentId: r.id, amount: 50 }, who, now);
    expect((await db.suppliers.get("s1"))?.balance).toBe(50);
    expect((await pendingOps(db)).map((o) => o.kind)).toEqual(["supplier.payment.create", "supplier.payment.update"]);
    await deletePaymentLocal(db, r.id, who, now);
    expect([(await db.suppliers.get("s1"))?.balance, await db.supplier_payments.count()]).toEqual([100, 0]);
    const ops = await pendingOps(db);
    await revertOps(db, [ops[2].opId]);
    expect((await db.suppliers.get("s1"))?.balance).toBe(50);
  });
});
```
- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline`.

- [ ] **Step 3: Implement** — `src/lib/offline/supplier-ops.ts`

```ts
import type { PosLocalDb } from "@/lib/offline/db";
import { enqueue } from "@/lib/offline/outbox";
import { sameValue } from "@/lib/offline/same-value";
import type { Who } from "@/lib/offline/catalog-ops";
import type { LocalSupplier, LocalSupplierPayment } from "@/lib/offline/types";

export type SupplierFailure = { success: false; code: "supplier_in_use" | "supplier_not_found" | "payment_not_found" };
export type SupplierResult = { success: true; id: string } | SupplierFailure;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const nul = (v: string | undefined | null) => (v && v.trim() ? v.trim() : null);

/** What the supplier form edits. Suppliers are open to every role (as online). */
export interface SupplierForm {
  name: string;
  phone: string;
  contactName?: string;
  email?: string;
  address?: string;
  taxId?: string;
  category?: string;
  paymentTerms?: string;
  deliverySchedule?: string;
  communicationChannel?: string;
  status: "ACTIVE" | "INACTIVE";
  logoUrl?: string;
  contractStartDate?: string | null;
  contractEndDate?: string | null;
  monthlySupplyQuota?: number;
  qualityRating?: number;
  notes?: string;
}

/** The form as server columns (same mapping as the online action). */
function columns(f: SupplierForm) {
  return {
    name: f.name.trim(), contact_name: nul(f.contactName), email: nul(f.email), phone: f.phone.trim(), address: nul(f.address), tax_id: nul(f.taxId),
    category: nul(f.category), payment_terms: nul(f.paymentTerms), delivery_schedule: nul(f.deliverySchedule), communication_channel: nul(f.communicationChannel),
    status: f.status === "INACTIVE" ? "inactive" : "active", logo_url: nul(f.logoUrl), contract_start_date: f.contractStartDate ?? null, contract_end_date: f.contractEndDate ?? null,
    monthly_supply_quota: f.monthlySupplyQuota ?? null, quality_rating: f.qualityRating ?? null, notes: nul(f.notes),
  };
}

export async function createSupplierLocal(db: PosLocalDb, f: SupplierForm, who: Who, now: () => Date = () => new Date()): Promise<SupplierResult> {
  const id = crypto.randomUUID();
  const iso = now().toISOString();
  const cols = columns(f);
  return db.transaction("rw", db.tables, async () => {
    await enqueue(
      db,
      {
        kind: "supplier.create", payload: { supplier_id: id, ...cols }, staffId: who.staffId, undo: { deletes: [{ table: "suppliers", id }] },
        apply: async () => {
          await db.suppliers.put({ id, ...cols, tax_id: cols.tax_id, balance: 0, logo_url: cols.logo_url, created_at: iso, updated_at: iso } as unknown as LocalSupplier);
        },
      },
      now
    );
    return { success: true, id } as const;
  });
}

export async function updateSupplierLocal(db: PosLocalDb, id: string, f: SupplierForm, who: Who, now: () => Date = () => new Date()): Promise<SupplierResult> {
  return db.transaction("rw", db.tables, async () => {
    const row = await db.suppliers.get(id);
    if (!row) return { success: false, code: "supplier_not_found" } as const;
    const next = columns(f) as Record<string, unknown>;
    const cur = row as unknown as Record<string, unknown>;
    const changes: Record<string, unknown> = {};
    const base: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(next)) {
      if (!sameValue(v, cur[k])) {
        changes[k] = v;
        base[k] = cur[k] ?? null;
      }
    }
    if (!Object.keys(changes).length) return { success: true, id } as const;
    await enqueue(
      db,
      {
        kind: "supplier.update", payload: { supplier_id: id, base, changes }, staffId: who.staffId,
        undo: { patches: [{ table: "suppliers", id, fields: Object.fromEntries(Object.keys(changes).map((k) => [k, cur[k] ?? null])) }] },
        apply: async () => {
          await db.suppliers.update(id, { ...changes, updated_at: now().toISOString() } as Partial<LocalSupplier>);
        },
      },
      now
    );
    return { success: true, id } as const;
  });
}

export async function deleteSupplierLocal(db: PosLocalDb, id: string, who: Who, now: () => Date = () => new Date()): Promise<SupplierResult> {
  return db.transaction("rw", db.tables, async () => {
    const row = await db.suppliers.get(id);
    if (!row) return { success: false, code: "supplier_not_found" } as const;
    // Online: "Cannot delete supplier with existing purchase orders."
    if ((await db.purchase_orders.where("supplier_id").equals(id).count()) > 0) return { success: false, code: "supplier_in_use" } as const;
    const { balance: _balance, created_at: _c, updated_at: _u, id: _id, ...known } = row as unknown as Record<string, unknown>;
    await enqueue(
      db,
      {
        kind: "supplier.delete", payload: { supplier_id: id, base: known }, staffId: who.staffId,
        undo: { puts: [{ table: "suppliers", row: row as unknown as Record<string, unknown> }] },
        apply: async () => {
          await db.suppliers.delete(id);
          await db.supplier_payments.where("supplier_id").equals(id).delete();
        },
      },
      now
    );
    return { success: true, id } as const;
  });
}

/** Create (no `paymentId`) or edit a payment: the balance moves by the difference, as `pos_supplier_payment_save`. */
export async function savePaymentLocal(
  db: PosLocalDb,
  input: { supplierId: string; paymentId?: string; amount: number; notes?: string },
  who: Who,
  now: () => Date = () => new Date()
): Promise<SupplierResult> {
  const amount = round2(input.amount);
  return db.transaction("rw", db.tables, async () => {
    const supplier = await db.suppliers.get(input.supplierId);
    if (!supplier) return { success: false, code: "supplier_not_found" } as const;
    if (!input.paymentId) {
      const id = crypto.randomUUID();
      const row: LocalSupplierPayment = { id, supplier_id: supplier.id, amount, payment_date: now().toISOString(), notes: input.notes?.trim() || null };
      await enqueue(
        db,
        {
          kind: "supplier.payment.create", payload: { payment_id: id, supplier_id: supplier.id, amount, notes: row.notes }, staffId: who.staffId,
          undo: { deletes: [{ table: "supplier_payments", id }], balances: [{ table: "suppliers", id: supplier.id, delta: amount }] },
          apply: async () => {
            await db.supplier_payments.put(row);
            await db.suppliers.update(supplier.id, { balance: round2(supplier.balance - amount) });
          },
        },
        now
      );
      return { success: true, id } as const;
    }
    const old = await db.supplier_payments.get(input.paymentId);
    if (!old) return { success: false, code: "payment_not_found" } as const;
    const diff = round2(amount - old.amount);
    await enqueue(
      db,
      {
        kind: "supplier.payment.update", payload: { payment_id: old.id, amount, notes: input.notes?.trim() || null }, staffId: who.staffId,
        undo: { patches: [{ table: "supplier_payments", id: old.id, fields: { amount: old.amount, notes: old.notes } }], balances: [{ table: "suppliers", id: supplier.id, delta: diff }] },
        apply: async () => {
          await db.supplier_payments.update(old.id, { amount, notes: input.notes?.trim() || null });
          await db.suppliers.update(supplier.id, { balance: round2(supplier.balance - diff) });
        },
      },
      now
    );
    return { success: true, id: old.id } as const;
  });
}

export async function deletePaymentLocal(db: PosLocalDb, paymentId: string, who: Who, now: () => Date = () => new Date()): Promise<SupplierResult> {
  return db.transaction("rw", db.tables, async () => {
    const pay = await db.supplier_payments.get(paymentId);
    if (!pay) return { success: false, code: "payment_not_found" } as const;
    const supplier = await db.suppliers.get(pay.supplier_id);
    await enqueue(
      db,
      {
        kind: "supplier.payment.delete", payload: { payment_id: paymentId }, staffId: who.staffId,
        undo: { puts: [{ table: "supplier_payments", row: pay as unknown as Record<string, unknown> }], balances: supplier ? [{ table: "suppliers", id: supplier.id, delta: -pay.amount }] : [] },
        apply: async () => {
          await db.supplier_payments.delete(paymentId);
          if (supplier) await db.suppliers.update(supplier.id, { balance: round2(supplier.balance + pay.amount) });
        },
      },
      now
    );
    return { success: true, id: paymentId } as const;
  });
}
```
`src/lib/offline/purchase-ops.ts`:
```ts
import type { PosLocalDb } from "@/lib/offline/db";
import type { Who } from "@/lib/offline/catalog-ops";
import { enqueue } from "@/lib/offline/outbox";
import type { LocalPurchaseOrder, UndoPlan } from "@/lib/offline/types";

export type PurchaseFailure = { success: false; code: "supplier_not_found" | "po_not_found" | "over_receive" | "po_has_received" | "po_not_pending" | "purchase_not_found" | "stock_too_low" | "nothing_to_receive" | "invalid_amount" };
export type PurchaseResult = { success: true; id: string } | PurchaseFailure;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const lineTotal = (l: { quantity: number; cost_price: number }) => round2(round2(l.cost_price) * round3(l.quantity));

export interface PurchaseOrderInput {
  supplierId: string;
  expectedDeliveryDate?: string | null;
  notes?: string | null;
  receiveNow: boolean;
  payment?: { mode: "full" | "partial" | "credit"; amount?: number };
  items: { productId: string; quantity: number; costPrice: number }[];
}

/** Create a purchase order; with `receiveNow` it also receives every line and records the payment (all in this PC, and in one operation). */
export async function createPurchaseOrderLocal(db: PosLocalDb, input: PurchaseOrderInput, who: Who, now: () => Date = () => new Date()): Promise<PurchaseResult> {
  return db.transaction("rw", db.tables, async () => {
    const supplier = await db.suppliers.get(input.supplierId);
    if (!supplier) return { success: false, code: "supplier_not_found" } as const;
    const id = crypto.randomUUID();
    const iso = now().toISOString();
    const lines = input.items.map((i) => ({ product_id: i.productId, quantity: round3(i.quantity), cost_price: round2(i.costPrice) }));
    const total = round2(lines.reduce((t, l) => t + lineTotal(l), 0));
    const amount = !input.receiveNow ? 0 : input.payment?.mode === "full" ? total : input.payment?.mode === "partial" ? round2(input.payment.amount ?? 0) : 0;
    if (input.receiveNow && input.payment?.mode === "partial" && (amount <= 0 || amount > total)) return { success: false, code: "invalid_amount" } as const;

    const products = await db.products.bulkGet(lines.map((l) => l.product_id));
    const po: LocalPurchaseOrder = {
      id, supplier_id: supplier.id, order_date: iso, expected_delivery_date: input.expectedDeliveryDate ? new Date(input.expectedDeliveryDate).toISOString() : null,
      status: input.receiveNow ? "completed" : "pending", total_cost: total, notes: input.notes?.trim() || null,
      // Placeholder item ids: the server's rows replace this order when the pull brings it back.
      items: lines.map((l, i) => ({ id: crypto.randomUUID(), purchase_order_id: id, product_id: l.product_id, product_title: products[i]?.title ?? "Product", quantity: l.quantity, received_quantity: input.receiveNow ? l.quantity : 0, cost_price: l.cost_price })),
    };
    const undo: UndoPlan = { deletes: [{ table: "purchase_orders", id }] };
    const payload = {
      po_id: id, supplier_id: supplier.id, expected_delivery_date: po.expected_delivery_date, notes: po.notes, items: lines,
      ...(input.receiveNow ? { receive_now: true, payment: input.payment ? { mode: input.payment.mode, ...(input.payment.mode === "partial" ? { amount } : {}) } : { mode: "credit" as const } } : {}),
    };
    const payId = amount > 0 ? crypto.randomUUID() : null;
    if (input.receiveNow) {
      undo.stock = lines.map((l) => ({ productId: l.product_id, delta: -l.quantity }));
      undo.balances = [{ table: "suppliers", id: supplier.id, delta: -(total - amount) }];
      if (payId) undo.deletes!.push({ table: "supplier_payments", id: payId });
    }
    await enqueue(
      db,
      {
        kind: "po.create", payload, staffId: who.staffId, undo,
        apply: async () => {
          await db.purchase_orders.put(po);
          if (!input.receiveNow) return;
          for (const l of lines) {
            const p = await db.products.get(l.product_id);
            if (p) await db.products.update(p.id, { stock: round3(p.stock + l.quantity) });
            const c = await db.product_costs.get(l.product_id);
            if (c && l.cost_price > 0) await db.product_costs.update(l.product_id, { last_cost: l.cost_price });
          }
          await db.suppliers.update(supplier.id, { balance: round2(supplier.balance + total - amount) });
          if (payId) await db.supplier_payments.put({ id: payId, supplier_id: supplier.id, amount, payment_date: iso, notes: "Order received" });
        },
      },
      now
    );
    return { success: true, id } as const;
  });
}

/** Book a delivery against an order (by item, as the dialog lists them): stock, received quantities, and what the supplier is owed. */
export async function receivePurchaseOrderLocal(
  db: PosLocalDb,
  poId: string,
  received: { itemId: string; receivedNow: number; expiryDate?: string }[],
  who: Who,
  now: () => Date = () => new Date()
): Promise<PurchaseResult> {
  return db.transaction("rw", db.tables, async () => {
    const po = await db.purchase_orders.get(poId);
    if (!po) return { success: false, code: "po_not_found" } as const;
    const wanted = new Map<string, { qty: number; expiry?: string }>();
    for (const r of received) {
      if (!(r.receivedNow > 0)) continue;
      const w = wanted.get(r.itemId) ?? { qty: 0 };
      wanted.set(r.itemId, { qty: round3(w.qty + r.receivedNow), expiry: r.expiryDate ?? w.expiry });
    }
    if (!wanted.size) return { success: false, code: "nothing_to_receive" } as const;
    let charge = 0;
    const lines: { product_id: string; received_now: number; expiry_date?: string }[] = [];
    const items = po.items.map((it) => {
      const w = wanted.get(it.id);
      if (!w) return it;
      if (it.received_quantity + w.qty > it.quantity + 0.0005) throw new Error("over_receive");
      charge += round2(it.cost_price * w.qty);
      if (it.product_id) lines.push({ product_id: it.product_id, received_now: w.qty, ...(w.expiry ? { expiry_date: w.expiry } : {}) });
      return { ...it, received_quantity: round3(it.received_quantity + w.qty) };
    });
    const status = items.every((i) => i.received_quantity >= i.quantity) ? "completed" : "partially_received";
    const supplier = await db.suppliers.get(po.supplier_id);
    await enqueue(
      db,
      {
        kind: "po.receive", payload: { po_id: poId, lines }, staffId: who.staffId,
        undo: {
          puts: [{ table: "purchase_orders", row: po as unknown as Record<string, unknown> }],
          stock: lines.map((l) => ({ productId: l.product_id, delta: -l.received_now })),
          balances: supplier ? [{ table: "suppliers", id: supplier.id, delta: -round2(charge) }] : [],
        },
        apply: async () => {
          await db.purchase_orders.put({ ...po, items, status });
          for (const l of lines) {
            const p = await db.products.get(l.product_id);
            if (p) await db.products.update(p.id, { stock: round3(p.stock + l.received_now) });
          }
          if (supplier) await db.suppliers.update(supplier.id, { balance: round2(supplier.balance + charge) });
        },
      },
      now
    );
    return { success: true, id: poId } as const;
  }).catch((e) => {
    if (e instanceof Error && e.message === "over_receive") return { success: false, code: "over_receive" } as const;
    throw e;
  });
}

export async function deletePurchaseOrderLocal(db: PosLocalDb, poId: string, who: Who, now: () => Date = () => new Date()): Promise<PurchaseResult> {
  return db.transaction("rw", db.tables, async () => {
    const po = await db.purchase_orders.get(poId);
    if (!po) return { success: false, code: "po_not_found" } as const;
    if (po.status !== "pending") return { success: false, code: "po_not_pending" } as const;
    if (po.items.some((i) => i.received_quantity > 0)) return { success: false, code: "po_has_received" } as const;
    await enqueue(
      db,
      {
        kind: "po.delete", payload: { po_id: poId }, staffId: who.staffId,
        undo: { puts: [{ table: "purchase_orders", row: po as unknown as Record<string, unknown> }] },
        apply: async () => {
          await db.purchase_orders.delete(poId);
        },
      },
      now
    );
    return { success: true, id: poId } as const;
  });
}

export interface DirectPurchaseInput {
  storeName?: string;
  notes?: string;
  items: { productId: string; quantity: number; costPrice: number; newPosPrice?: number; expiryDate?: string }[];
}

export async function createDirectPurchaseLocal(db: PosLocalDb, input: DirectPurchaseInput, who: Who, now: () => Date = () => new Date()): Promise<PurchaseResult> {
  return db.transaction("rw", db.tables, async () => {
    const id = crypto.randomUUID();
    const iso = now().toISOString();
    const lines = input.items.map((i) => ({
      product_id: i.productId, quantity: round3(i.quantity), cost_price: round2(i.costPrice),
      ...(i.newPosPrice && i.newPosPrice > 0 ? { new_pos_price: round2(i.newPosPrice) } : {}), ...(i.expiryDate ? { expiry_date: i.expiryDate } : {}),
    }));
    const products = await db.products.bulkGet(lines.map((l) => l.product_id));
    const total = round2(lines.reduce((t, l) => t + lineTotal(l), 0));
    const patches = lines.flatMap((l, i) => (l.new_pos_price && products[i] ? [{ table: "products", id: l.product_id, fields: { price: products[i]!.price, pos_price: products[i]!.pos_price ?? null } }] : []));
    await enqueue(
      db,
      {
        kind: "directPurchase.create",
        payload: { purchase_id: id, vendor_name: input.storeName?.trim() || null, notes: input.notes?.trim() || null, items: lines },
        staffId: who.staffId,
        undo: { deletes: [{ table: "direct_purchases", id }], stock: lines.map((l) => ({ productId: l.product_id, delta: -l.quantity })), patches },
        apply: async () => {
          await db.direct_purchases.put({
            id, vendor_name: input.storeName?.trim() || null, notes: input.notes?.trim() || null, total_cost: total, purchase_date: iso,
            items: lines.map((l, i) => ({ id: crypto.randomUUID(), product_id: l.product_id, product_title: products[i]?.title ?? "Product", quantity: l.quantity, cost_price: l.cost_price })),
          });
          for (const [i, l] of lines.entries()) {
            const p = products[i];
            if (!p) continue;
            await db.products.update(p.id, { stock: round3(p.stock + l.quantity), ...(l.new_pos_price ? { price: l.new_pos_price, pos_price: l.new_pos_price } : {}) });
          }
        },
      },
      now
    );
    return { success: true, id } as const;
  });
}

/** Undo a purchase: only while the stock it added is still there (the server checks the batches too and may still refuse). */
export async function deleteDirectPurchaseLocal(db: PosLocalDb, purchaseId: string, who: Who, now: () => Date = () => new Date()): Promise<PurchaseResult> {
  return db.transaction("rw", db.tables, async () => {
    const dp = await db.direct_purchases.get(purchaseId);
    if (!dp) return { success: false, code: "purchase_not_found" } as const;
    const need = new Map<string, number>();
    for (const i of dp.items) if (i.product_id) need.set(i.product_id, round3((need.get(i.product_id) ?? 0) + i.quantity));
    for (const [productId, qty] of need) {
      const p = await db.products.get(productId);
      if (p && p.stock < qty) return { success: false, code: "stock_too_low" } as const;
    }
    await enqueue(
      db,
      {
        kind: "directPurchase.delete", payload: { purchase_id: purchaseId }, staffId: who.staffId,
        undo: { puts: [{ table: "direct_purchases", row: dp as unknown as Record<string, unknown> }], stock: [...need].map(([productId, qty]) => ({ productId, delta: qty })) },
        apply: async () => {
          await db.direct_purchases.delete(purchaseId);
          for (const [productId, qty] of need) {
            const p = await db.products.get(productId);
            if (p) await db.products.update(productId, { stock: round3(p.stock - qty) });
          }
        },
      },
      now
    );
    return { success: true, id: purchaseId } as const;
  });
}
```
The `sale-style` rollback: an error thrown inside the transaction callback (the `over_receive` throw) aborts the Dexie transaction; the `.catch` maps it.

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint
git add -A && git commit -m "feat(offline): local supplier, payment, purchase order and direct purchase writers"
```

---

## Task B7: `/suppliers` and `/suppliers/[id]` on the local copy (POS, test first for the id helper)

**Files:**
- Create: `src/hooks/use-route-id.ts`, `src/hooks/__tests__/use-route-id.test.ts`, `src/hooks/use-supplier-data.ts`, `src/hooks/use-supplier-ops.ts`, `src/components/suppliers/suppliers-page-data.tsx`, `src/components/suppliers/supplier-detail-page-data.tsx`
- Modify: `src/app/suppliers/page.tsx`, `src/app/suppliers/[id]/page.tsx`, `src/components/suppliers/{supplier-form,supplier-table,supplier-payment-sheet,supplier-credit-sheet,purchase-order-list,receive-stock-dialog,supplier-detail-page-client}.tsx`, `src/lib/offline/thin-pages.ts`, locales

- [ ] **Step 1: The id helper (never `useParams`)** — test `src/hooks/__tests__/use-route-id.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import { routeIdFrom } from "@/hooks/use-route-id";

describe("routeIdFrom", () => {
  it("reads the id from the URL, not from the page that was cached", () => {
    expect(routeIdFrom("/suppliers/abc-123", "/suppliers")).toBe("abc-123");
    expect(routeIdFrom("/suppliers/abc-123/", "/suppliers")).toBe("abc-123");
    expect(routeIdFrom("/suppliers/a%20b", "/suppliers")).toBe("a b");
  });
  it("is null where there is no id", () => {
    expect(routeIdFrom("/suppliers", "/suppliers")).toBeNull();
    expect(routeIdFrom("/customers/x", "/suppliers")).toBeNull();
  });
});
```
`src/hooks/use-route-id.ts`:
```ts
"use client";

import { usePathname } from "next/navigation";

/** The id after `base` in a pathname, or null. Pure (tested). */
export function routeIdFrom(pathname: string, base: string): string | null {
  if (!pathname.startsWith(`${base}/`)) return null;
  const id = pathname.slice(base.length + 1).split("/")[0];
  return id ? decodeURIComponent(id) : null;
}

/**
 * A detail page's id, read from the URL with usePathname(). NEVER useParams(): offline, the page may be
 * rendered from another item's cached shell, and useParams() would return THAT item's id (spike rule 1).
 */
export function useRouteId(base: string): string | null {
  return routeIdFrom(usePathname() ?? "", base);
}
```
- [ ] **Step 2: Hooks** — `src/hooks/use-supplier-data.ts`:
```ts
"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useMemo } from "react";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { canHoldCosts } from "@/lib/offline/costs";
import { getMeta } from "@/lib/offline/db";
import { localToDirectPurchase, localToSupplier, productOptions, supplierDetail } from "@/lib/offline/supplier-data";

/** Suppliers, direct purchases and the product picker, live from this PC. */
export function useSupplierData() {
  const { db } = useSync();
  const { user } = useAuth();
  const showCost = canHoldCosts(user?.posRole);
  const local = useLiveQuery(
    async () =>
      db
        ? {
            suppliers: await db.suppliers.toArray(),
            payments: await db.supplier_payments.toArray(),
            credits: await db.supplier_credits.toArray(),
            orders: await db.purchase_orders.toArray(),
            direct: await db.direct_purchases.toArray(),
            products: await db.products.toArray(),
            costs: showCost ? await db.product_costs.toArray() : [],
            synced: !!(await getMeta<string>(db, "cursor")),
          }
        : undefined,
    [db, showCost]
  );
  return useMemo(() => {
    if (!local) return { loading: true, ready: false, suppliers: [], direct: [], options: [], detail: () => null as ReturnType<typeof supplierDetail> | null };
    return {
      loading: false,
      ready: local.synced,
      suppliers: local.suppliers.map(localToSupplier).sort((a, b) => a.name.localeCompare(b.name)),
      direct: local.direct.map(localToDirectPurchase).sort((a, b) => b.purchaseDate.getTime() - a.purchaseDate.getTime()),
      options: productOptions(local.products, local.costs, local.orders, showCost),
      detail: (id: string) => {
        const s = local.suppliers.find((x) => x.id === id);
        return s ? supplierDetail(s, local.orders.filter((o) => o.supplier_id === id), local.payments.filter((p) => p.supplier_id === id), local.credits.filter((c) => c.supplier_id === id)) : null;
      },
    };
  }, [local, showCost]);
}
```
`src/hooks/use-supplier-ops.ts` (same shape as `useCatalogOps`: `db`, `syncNow`, `who = { staffId: user?.staff?.id ?? null, role: user?.posRole ?? null }`; returns `{ createSupplier, updateSupplier, deleteSupplier, savePayment, deletePayment, createPurchaseOrder, receivePurchaseOrder, deletePurchaseOrder, createDirectPurchase, deleteDirectPurchase }` each calling its writer and `syncNow()` when `success`, `null` until the database is open).

- [ ] **Step 3: Thin pages**

`src/app/suppliers/page.tsx`:
```tsx
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { SuppliersPageData } from "@/components/suppliers/suppliers-page-data";
import { getSession } from "@/lib/blink/session";

export default async function SuppliersPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <SuppliersPageData />
      </MainLayout>
    </AuthGuard>
  );
}
```
`src/app/suppliers/[id]/page.tsx` — same, with `SupplierDetailPageData`, keeping `export const maxDuration = 60;` (the invoice-scan dialog); **no `params` is read**: the page is the same for every id, which is what lets one cached shell serve them all.

`suppliers-page-data.tsx`: `useSupplierData()`; loading spinner / first-sync notice (same as `InventoryPageData`); `<SuppliersPageClient initialSuppliers={suppliers} />`.
`supplier-detail-page-data.tsx`:
```tsx
"use client";

import { Loader2 } from "lucide-react";

import { SupplierDetailPageClient } from "@/components/suppliers/supplier-detail-page-client";
import { useRouteId } from "@/hooks/use-route-id";
import { useSupplierData } from "@/hooks/use-supplier-data";
import { useTranslation } from "@/hooks/use-translation";

export function SupplierDetailPageData() {
  const { t } = useTranslation();
  const id = useRouteId("/suppliers");
  const data = useSupplierData();
  if (data.loading) return <div className="flex h-[60vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const supplier = id ? data.detail(id) : null;
  if (!supplier) return <div className="p-4 text-sm text-muted-foreground">{t("suppliers.local.notFound")}</div>;
  return <SupplierDetailPageClient initialSupplier={supplier} allProducts={data.options} />;
}
```
- [ ] **Step 4: Edits of the components**

`supplier-form.tsx`: replace `import { upsertSupplier } from "@/app/suppliers/actions";` with `import { useSupplierOps } from "@/hooks/use-supplier-ops";` and `import { saveFailure } from "@/lib/offline/save-failure";` is not needed (supplier failures are not form fields). Add `const ops = useSupplierOps();`. In `onSubmit` replace from `const formData = new FormData();` through `const result = await upsertSupplier(formData);` with:
```ts
    const day = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
    const input = { ...data, contractStartDate: day(data.contractStartDate), contractEndDate: day(data.contractEndDate) };
    const saved = !ops ? null : supplier ? await ops.updateSupplier(supplier.id, input) : await ops.createSupplier(input);
    const result: { success?: boolean; errors?: Record<string, string[]>; message?: string } = saved?.success ? { success: true } : { message: t("pos.tillNotReady") };
```
(`data` already matches `SupplierForm`: `name, phone, contactName, email, address, taxId, category, paymentTerms, deliverySchedule, communicationChannel, status, logoUrl, monthlySupplyQuota, qualityRating, notes`.)

`supplier-table.tsx`: replace the `deleteSupplier` import with `useSupplierOps`; `const result = await deleteSupplier(selectedSupplier.id);` becomes
```ts
    const done = ops ? await ops.deleteSupplier(selectedSupplier.id) : null;
    const result = done?.success ? { success: true as const } : { success: false as const, error: done && "code" in done && done.code === "supplier_in_use" ? t("suppliers.local.inUse") : undefined };
```
`supplier-payment-sheet.tsx`: replace the import of `upsertSupplierPayment, deleteSupplierPayment`; the submit block (`const formData = …` to `const result = await upsertSupplierPayment(formData);`) becomes
```ts
        const saved = ops ? await ops.savePayment({ supplierId: supplier.id, paymentId: payment?.id, amount: data.amount, notes: data.notes }) : null;
        const result = saved?.success ? { success: true as const } : { success: false as const, error: t("pos.tillNotReady") };
```
and `const result = await deleteSupplierPayment(payment.id);` becomes `const done = ops ? await ops.deletePayment(payment.id) : null; const result = done?.success ? { success: true as const } : { success: false as const, error: t("pos.tillNotReady") };`.
`supplier-credit-sheet.tsx`: wrap the sheet's trigger (in `supplier-detail-page-client.tsx`, the button that opens it) in `<OnlineOnly inline>`; credits keep their online actions.
`purchase-order-list.tsx`: `deletePurchaseOrder(selectedPo.id)` → `ops.deletePurchaseOrder(selectedPo.id)` with the same `{success, error}` mapping (`po_has_received` → `t("suppliers.local.poHasReceived")`). `receive-stock-dialog.tsx`: the call to `receivePurchaseOrderItems(purchaseOrder.id, itemsToReceive)` becomes `ops.receivePurchaseOrder(purchaseOrder.id, itemsToReceive.map((i) => ({ itemId: i.purchaseOrderItemId, receivedNow: i.receivedNow, expiryDate: i.expiryDate })))`; `over_receive` → `t("suppliers.local.overReceive")`.
`supplier-detail-page-client.tsx`: wrap `<ScanInvoiceButton supplierId={supplier.id} />` in `<OnlineOnly inline>`.

`thin-pages.ts`: `THIN_PAGES` gains `"/suppliers"`; `DETAIL_SHELLS` gains
```ts
  // /suppliers/<id>, but not the static /suppliers/new-purchase-order, which is its own thin page.
  { pattern: /^\/suppliers\/(?!new-purchase-order(?:\/|$))[^/]+\/?$/, warm: "/suppliers/shell" },
```
and the test from Task A12 changes its expectations: `detailShellFor("/suppliers/abc")` → `"/suppliers/shell"`, `detailShellFor("/suppliers/new-purchase-order")` → `null`. (`/suppliers/shell` is a fine warm path: the page never reads the id on the server.)

Texts (`suppliers.json`) en: `"suppliers.local.notFound": "This supplier is not on this PC."`, `"suppliers.local.inUse": "This supplier has purchase orders, so it cannot be deleted."`, `"suppliers.local.poHasReceived": "This order already received stock, so it cannot be deleted."`, `"suppliers.local.overReceive": "You cannot receive more than was ordered."`. fr: `"Ce fournisseur n'est pas sur ce PC."`, `"Ce fournisseur a des commandes : il ne peut pas être supprimé."`, `"Cette commande a déjà reçu du stock : elle ne peut pas être supprimée."`, `"Vous ne pouvez pas recevoir plus que la quantité commandée."`. ar: `"هذا المورد غير موجود على هذا الحاسوب."`, `"لهذا المورد طلبيات شراء لذلك لا يمكن حذفه."`, `"استلمت هذه الطلبية مخزوناً بالفعل لذلك لا يمكن حذفها."`, `"لا يمكنك استلام أكثر من الكمية المطلوبة."`.

- [ ] **Step 5: Verify and commit**

```bash
npx vitest run src/hooks src/lib/offline && npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(suppliers): suppliers list and detail on the local copy; writes through the queue"
```

---

## Task B8: The new-purchase-order screen works from the local copy (POS, test first)

The screen's data comes from server actions: `lookupPurchaseBarcode`, `searchPurchaseProducts`, `getUsualProducts`, `quickCreateForOrder`, `addLibraryForOrder`, `savePurchaseOrder`, `getSuppliers`. Library and invoice scan are online-only; the rest is local.

**Files:**
- Create: `src/lib/offline/po-finder.ts`, `__tests__/po-finder.test.ts`, `src/components/purchase-order/purchase-order-page-data.tsx`
- Modify: `src/app/suppliers/new-purchase-order/page.tsx`, `src/components/purchase-order/{use-purchase-finder.ts,use-po-scan.ts,purchase-order-screen.tsx,po-header.tsx,po-finder.tsx}`

- [ ] **Step 1: Failing tests** — `__tests__/po-finder.test.ts`
```ts
import { describe, expect, it } from "vitest";

import { findByCode, lowStock, searchLocal, usualProducts } from "@/lib/offline/po-finder";
import type { ApiPurchaseOrder } from "@/lib/blink/types/suppliers";
import type { LocalProduct } from "@/lib/offline/types";

const p = (id: string, title: string, over: Partial<LocalProduct> = {}): LocalProduct => ({ id, title, image: "", category: "", barcodes: [`${id}000000`], price: 100, stock: 5, min_stock: 0, sale_unit: "each", updated_at: "u", ...over });
const products = [p("a", "Milk 1L", { brand: "Candia" }), p("b", "Rice"), p("c", "Milkshake", { stock: 1, min_stock: 3 }), p("d", "Sugar", { stock: 0, min_stock: 2 })];
const orders = [
  { id: "o1", supplier_id: "s1", status: "completed", order_date: "2026-12-01T00:00:00Z", items: [{ id: "i1", purchase_order_id: "o1", product_id: "a", product_title: "Milk 1L", quantity: 10, received_quantity: 10, cost_price: 80 }] },
  { id: "o2", supplier_id: "s1", status: "pending", order_date: "2026-12-04T00:00:00Z", items: [{ id: "i2", purchase_order_id: "o2", product_id: "a", product_title: "Milk 1L", quantity: 5, received_quantity: 0, cost_price: 85 }] },
  { id: "o3", supplier_id: "s2", status: "cancelled", order_date: "2026-12-05T00:00:00Z", items: [{ id: "i3", purchase_order_id: "o3", product_id: "b", product_title: "Rice", quantity: 1, received_quantity: 0, cost_price: 9 }] },
] as ApiPurchaseOrder[];

describe("po finder", () => {
  it("finds by barcode, primary or extra", () => {
    expect(findByCode(products, "a000000")?.id).toBe("a");
    expect(findByCode(products, "zzz")).toBeUndefined();
  });
  it("ranks name matches: starts with first, then contains; brand and barcode count", () => {
    expect(searchLocal(products, "milk").map((x) => x.id)).toEqual(["a", "c"]);
    expect(searchLocal(products, "candia").map((x) => x.id)).toEqual(["a"]);
    expect(searchLocal(products, "").length).toBe(4);
  });
  it("lists what ran low, emptiest first", () => {
    expect(lowStock(products).map((x) => x.id)).toEqual(["d", "c"]);
  });
  it("knows a supplier's usual products and the last cost it paid (cancelled orders ignored)", () => {
    const u = usualProducts(orders, "s1");
    expect(u).toEqual([{ productId: "a", times: 2, lastQty: 5, lastCost: 85, lastBoughtAt: "2026-12-04T00:00:00Z" }]);
    expect(usualProducts(orders, "s2")).toEqual([]);
  });
});
```
- [ ] **Step 2: Implement** — `src/lib/offline/po-finder.ts`
```ts
import type { ApiPurchaseOrder } from "@/lib/blink/types/suppliers";
import { normalizeSearch } from "@/lib/search-normalize";
import type { LocalProduct } from "@/lib/offline/types";

/** Purchase-screen lookups answered from this PC (the online versions are server-side and also search the Blink Library). */
export const findByCode = (products: LocalProduct[], code: string): LocalProduct | undefined => products.find((p) => p.barcodes.includes(code.trim()));

export function searchLocal(products: LocalProduct[], query: string, limit = 30): LocalProduct[] {
  const q = normalizeSearch(query);
  if (!q) return products.slice(0, limit);
  const scored: [number, LocalProduct][] = [];
  for (const p of products) {
    const name = normalizeSearch(p.title);
    const hit = name.startsWith(q) ? 0 : name.split(" ").some((w) => w.startsWith(q)) ? 1 : name.includes(q) ? 2 : normalizeSearch(p.brand ?? "").includes(q) || p.barcodes.some((b) => b.includes(q)) ? 3 : -1;
    if (hit >= 0) scored.push([hit, p]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].title.localeCompare(b[1].title)).slice(0, limit).map(([, p]) => p);
}

/** Products at or below their alert level (and with an alert level), emptiest first. */
export const lowStock = (products: LocalProduct[], limit = 12): LocalProduct[] =>
  products.filter((p) => p.min_stock > 0 && p.stock <= p.min_stock).sort((a, b) => a.stock - b.stock || a.title.localeCompare(b.title)).slice(0, limit);

/** What a supplier is usually asked for: times ordered, the last quantity and the last cost (cancelled orders ignored). */
export function usualProducts(orders: ApiPurchaseOrder[], supplierId: string) {
  const by = new Map<string, { times: number; at: string; qty: number; cost: number }>();
  for (const o of orders) {
    if (o.supplier_id !== supplierId || o.status === "cancelled") continue;
    for (const i of o.items) {
      if (!i.product_id) continue;
      const cur = by.get(i.product_id);
      const newer = !cur || o.order_date >= cur.at;
      by.set(i.product_id, { times: (cur?.times ?? 0) + 1, at: newer ? o.order_date : cur!.at, qty: newer ? Number(i.quantity) : cur!.qty, cost: newer ? Number(i.cost_price) : cur!.cost });
    }
  }
  return [...by.entries()].sort((a, b) => b[1].times - a[1].times || b[1].at.localeCompare(a[1].at)).map(([productId, v]) => ({ productId, times: v.times, lastQty: v.qty, lastCost: v.cost, lastBoughtAt: v.at }));
}
```
- [ ] **Step 3: The screen**

`src/app/suppliers/new-purchase-order/page.tsx` becomes thin: session check, `AuthGuard`, `MainLayout`, `<Suspense><PurchaseOrderPageData /></Suspense>` (the `?supplier=` query is read on the client with `useSearchParams`).
`purchase-order-page-data.tsx`:
```tsx
"use client";

import { Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";

import { PurchaseOrderScreen } from "@/components/purchase-order/purchase-order-screen";
import { useSupplierData } from "@/hooks/use-supplier-data";

export function PurchaseOrderPageData() {
  const supplier = useSearchParams().get("supplier") ?? undefined;
  const { loading, suppliers } = useSupplierData();
  if (loading) return <div className="flex h-[60vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  return <PurchaseOrderScreen initialSuppliers={suppliers} initialSupplierId={supplier} />;
}
```
`use-purchase-finder.ts`: replace the two server-action calls by local lookups. Add a prop-less hook body using `useSync()` + `useLiveQuery` for products and orders; keep the hook's return shape `{ usual, low, products, library, loading, failed, query }`:
- `usual`: `usualProducts(orders, supplierId)` joined with local products into `UsualProduct` (`name: p.title`, `image: p.image || null`, `barcode: p.barcodes[0] ?? null`, `stock`, `minStock: p.min_stock`, `unit: p.sale_unit`, `costPrice: last cost (cost row) else null`, `posPrice: p.pos_price ?? p.price`, `lastCost`, `lastBoughtAt: new Date(...)`, `times`, `lastQty`);
- `low`: `lowStock(products)` mapped to `PurchaseProduct` the same way;
- `products`: `searchLocal(products, q)` mapped; `source === "low"` returns `lowStock`;
- `library`: `[]` always, and `failed` false. The finder component shows the Library section inside `<OnlineOnly>` (see Step 4).
Debounce and sequence logic can go: the data is local and synchronous inside a `useMemo`.
`use-po-scan.ts`: `lookupPurchaseBarcode(code, supplierId)` becomes a local `findByCode` → `{ kind: "product", product }` or `{ kind: "none", code }`; online it may still ask the server for a **library** match only when `connectivity === "online"` (keep the existing call for that branch, ignoring its `product` answer).
`purchase-order-screen.tsx` edits (current code quoted above):
- `import { getSuppliers } from "@/app/suppliers/actions";` and `addLibraryForOrder, quickCreateForOrder, savePurchaseOrder` imports → `useSupplierOps`, `useCatalogOps`, `useSupplierData`;
- `addLibrary` stays (online only) — wrap the library "add" button area in `<OnlineOnly>` (in `po-finder.tsx`/`po-library-card.tsx`: the whole library section);
- `quickCreate`: replace `const r = await quickCreateForOrder({ name: v.name, barcode: scanner.createCode, cost: v.cost, price: v.price, unit: v.unit });` by `const r = await catalog?.createProduct({ name: v.name, barcodes: [scanner.createCode], price: v.price, costPrice: v.cost > 0 ? v.cost : null, stock: 0, minStock: 0, category: "", unit: v.unit.toUpperCase(), image: "", productionDate: null, expiryDate: null })`, then read the new product from the local `products` by `r.id` to build the `PurchaseProduct` for `addProduct(...)`; on `success: false` toast `t("inventory.local.err.<code>")`. The product's operation is queued first, so the purchase order that uses it carries `needs` and is refused together with it if the product is refused;
- `save`: replace `const res = await savePurchaseOrder({...})` by `ops.createPurchaseOrder({ supplierId, expectedDeliveryDate: expectedDate || null, notes, receiveNow, payment, items: linesRef.current.map(...) })` and map `{ success }` → the existing `if (!res.success)` flow (`res.error` becomes the translated code);
- `refreshSuppliers`: after the supplier sheet closes, read `suppliers` from `useSupplierData()` (live) instead of calling `getSuppliers()`: drop the function and select the newest supplier not in `before`.
- the draft already lives in `localStorage` (`draftKey`), so a hard navigation offline keeps it (spike rule 4).
`po-header.tsx`: wrap `InvoiceScanDialog` trigger in `<OnlineOnly inline>`.

- [ ] **Step 4: Verify and commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(purchases): the new purchase order screen finds, scans and saves from the local copy"
```

---

## Task B9: `/purchases` (direct purchases) on the local copy (POS)

**Files:**
- Create: `src/components/purchases/purchases-page-data.tsx`
- Modify: `src/app/purchases/page.tsx`, `src/components/purchases/{direct-purchase-sheet,purchases-list,purchases-page-client}.tsx`, `src/lib/offline/thin-pages.ts`

- [ ] **Step 1:** `src/app/purchases/page.tsx` → thin (session check + `PurchasesPageData`, keep `export const maxDuration = 60;`). `purchases-page-data.tsx`: `useSupplierData()` → `<PurchasesPageClient initialPurchases={direct} allProducts={options} />` (loading and first-sync states as before).
- [ ] **Step 2:** `direct-purchase-sheet.tsx`: replace `import { createDirectPurchase } from "@/app/purchases/actions";` with `useSupplierOps`; the call `const result = await createDirectPurchase(items.map(...), storeName, notes);` becomes
```ts
        const saved = ops ? await ops.createDirectPurchase({
            items: items.map(i => ({ productId: i.productId, quantity: Number(i.quantity), costPrice: Number(i.costPrice), newPosPrice: Number(i.newPosPrice) > 0 ? Number(i.newPosPrice) : undefined, expiryDate: i.expiry || undefined })),
            storeName,
            notes,
        }) : null;
        const result = saved?.success ? { success: true as const } : { success: false as const, error: t("pos.tillNotReady") };
```
`purchases-list.tsx`: `deleteDirectPurchase(selectedPurchase.id)` → `ops.deleteDirectPurchase(...)` with `stock_too_low` → `t("purchases.local.stockTooLow")`. `purchases-page-client.tsx`: wrap `<ScanInvoiceButton deepLinkParam="scan" />` in `<OnlineOnly inline>`; `router.refresh()` in `onSheetClose` is harmless (leave it).
- [ ] **Step 3:** `thin-pages.ts`: add `"/purchases"` and `"/suppliers/new-purchase-order"` to `THIN_PAGES`.
- [ ] **Step 4: Texts** (`purchases.json`) en `"purchases.local.stockTooLow": "Some of this purchase was already sold. Adjust the stock instead."`; fr `"Une partie de cet achat a déjà été vendue. Ajustez plutôt le stock."`; ar `"تم بيع جزء من هذا الشراء بالفعل. عدّل المخزون بدلاً من ذلك."`.
- [ ] **Step 5: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(purchases): direct purchases on the local copy"
```

---

## Task B10: Cache the supplier shells (POS)

- [ ] **Step 1:** Everything needed is in `thin-pages.ts` (Tasks B7 and B9) and the service-worker rules of A12. In `src/lib/offline/__tests__/thin-pages.test.ts` the expectations become: `THIN_PAGES` contains `/suppliers`, `/purchases`, `/suppliers/new-purchase-order`; `detailShellFor("/suppliers/abc")` is `"/suppliers/shell"`; `detailShellFor("/suppliers/new-purchase-order")` is `null`; `detailShellFor("/suppliers")` is `null`.
- [ ] **Step 2: Check the order of the service-worker rules.** In `src/app/sw.ts` the thin-pages matcher (exact paths) comes first, then the detail matcher; `/suppliers/new-purchase-order` is an exact thin path and must not fall into the detail pattern (the negative lookahead in the pattern makes sure of it). Add a unit test for the pattern in `thin-pages.test.ts`: `DETAIL_SHELLS[0].pattern.test("/suppliers/new-purchase-order")` is false and `.test("/suppliers/9b2c…")` is true.
- [ ] **Step 3: Verify and commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run build
git add -A && git commit -m "feat(offline): cache the supplier and purchase shells"
```

---

## Task B11: Review list — supplier texts (POS, test first)

- [ ] **Step 1: Failing tests** — add to `src/lib/__tests__/sync-issue-text.test.ts`:
```ts
  it("covers the supplier items", () => {
    expect(issueText({ kind: "supplier_overpaid", details: { name: "Acme", balance: -30 } }).lines[0]).toEqual({ key: "sync.review.line.overpaid", vars: { name: "Acme", balance: -30 } });
    expect(issueText({ kind: "supplier_merged", details: { name: "Acme", existing_name: "ACME" } }).key).toBe("sync.review.kind.supplier_merged");
    expect(issueText({ kind: "edit_conflict", details: { entity: "supplier", entity_id: "s1", title: "Acme", fields: [{ field: "phone", mine: "2", theirs: "3" }] } }).keepMine).toBe(true);
  });
```
- [ ] **Step 2: Implement** — in `sync-issue-text.ts` add `supplier_overpaid` and `supplier_merged` to `KNOWN` and branches
```ts
  } else if (issue.kind === "supplier_overpaid") {
    lines = [{ key: "sync.review.line.overpaid", vars: { name: str(d.name), balance: num(d.balance) } }];
  } else if (issue.kind === "supplier_merged") {
    lines = [{ key: "sync.review.line.supplierMerged", vars: { name: str(d.name), existing: str(d.existing_name) } }];
  }
```
(`balance` is already a money variable: add it to `MONEY_VARS` in `review-list.tsx`; it is there from 1B as `balance`.) `edit_conflict` already handles `entity: "supplier"`.
- [ ] **Step 3: Texts** — `sync.json` en:
```json
    "sync.review.kind.supplier_overpaid": "Paid a supplier more than was owed",
    "sync.review.kind.supplier_merged": "Supplier merged with an existing one",
    "sync.review.line.overpaid": "{{name}} now owes you {{balance}} (a negative balance).",
    "sync.review.line.supplierMerged": "{{name}} has the same name as {{existing}}, so nothing new was added."
```
fr: `"Fournisseur payé plus que le dû"`, `"Fournisseur fusionné avec un fournisseur existant"`, `"{{name}} a maintenant un solde négatif ({{balance}})."`, `"{{name}} porte le même nom que {{existing}} : rien n'a été ajouté."`. ar: `"تم دفع مبلغ للمورد أكثر من المستحق"`, `"تم دمج المورد مع مورد موجود"`, `"رصيد {{name}} أصبح سالباً ({{balance}})."`, `"{{name}} له نفس اسم {{existing}} لذلك لم تتم إضافة شيء."`.
- [ ] **Step 4: Verify and commit**

```bash
npx vitest run src/lib && npm run typecheck && npm run lint
git add -A && git commit -m "feat(sync): review texts for suppliers and purchases"
```

---

## Task B12: Review of both branches, end-to-end check, spec and wiki

- [ ] **Step 1: Review.** One pass over the diff since 3A in both worktrees, brief as in A14, plus:
1. Can a purchase order, a receipt or a payment be applied twice or in the wrong order (`pos_op_once`, `needs`, device order)? Compare the local effects (`purchase-ops.ts`) with the SQL line by line: rounding, what a receipt charges, what "received now" pays.
2. Are batches, movements, order and payment dates really the time it happened (scenarios) and never in the future?
3. Does `pos_apply_client_id` stay inert for the live app? (Scenario 9.)
4. Does the review list show an over-receipt, an overpayment, a merged supplier, a refused chain and an edit conflict, in three languages?
5. Does every detail page read its id with `usePathname()` and does `/suppliers/new-purchase-order` never fall into the detail shell?
Fix what it finds; re-run all tests in both worktrees.

- [ ] **Step 2: End-to-end checklist** (production build, Chrome, owner; "offline" = stop both local servers). **Needs** both migrations applied and the server running.

| # | Do | See |
|---|---|---|
| 1 | After the update, open `/suppliers`, a supplier, `/suppliers/new-purchase-order`, `/purchases` | One full sync; all four as before. |
| 2 | Offline: reload each of them; open a supplier you never opened online | All open from the cache; the never-opened supplier opens too (spike rule 3), with its own data (id read from the URL). |
| 3 | Offline: add a supplier, edit its phone, record a payment of 30 | Listed at once; balance down by 30; pill counts 3. |
| 4 | Offline: new purchase order for two products, **received now**, paid in part | One operation; stock and supplier balance move on this PC; the order is "completed". |
| 5 | Offline: a pending order, then receive 4 of 10 with an expiry date | Order "partially received"; stock +4. |
| 6 | Offline: a direct purchase with a new till price | Stock up, price changed on the grid of the till. |
| 7 | Online again | Everything sent once. SQL (user): the orders keep the till's ids; `pos_stock_batches.received_at` and `pos_supplier_payments.payment_date` are the offline times; the supplier balance equals the online arithmetic. |
| 8 | Offline: quick-create an unknown barcode inside a new order; make the server refuse the product (as in A14 step 9) | The product, the order and its receipt are listed together under "Refused together"; the order and product vanish from the screens. |
| 9 | Two browsers: both receive the same order offline | The second is refused ("more than ordered … another till may have booked the same delivery"). |
| 10 | Offline: add a supplier with the name of an existing one | After sync: no duplicate; info "Supplier merged"; an order made offline for it is on the existing supplier. |
| 11 | Pay a supplier more than it is owed | Recorded; "Paid a supplier more than was owed". |
| 12 | Cashier: open `/suppliers/new-purchase-order` offline | Works; cost starts at the last cost on the order history (or 0); no cost data on the PC from the product tables. |
| 13 | Offline: Blink Library search, invoice scan, supplier credits | "Needs internet". |
| 14 | Arabic | New texts in Arabic; tables right-to-left. |

- [ ] **Step 3: Spec** — in `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md` §4.2 add `supplier_credits`, `purchase_orders`, `direct_purchases` as local tables and note supplier credits stay online; §11 Stage 3 row: "…supplier credits stay online".
- [ ] **Step 4: Wiki** — update `entities/blink-pos.md` (3B: wrappers, id trigger, dated purchases, detail shell) and append to `log.md`.

---

## Self-review (done while writing)

- **Spec coverage (stage 3 row):** products and categories create/edit/delete → A4, A9, A11; stock adjustments and history → A1, A4, A9, A11; direct purchases → B1, B3, B6, B9; purchase orders create/receive/received-now → B1, B3, B6, B8; suppliers list/detail/create/edit and payments → B2, B6, B7; packs read-only → A12. §5 rules: received stock as dated batch → A1/B1 wrappers; differences, no counts → A4 (`strict` payload, no absolute field); field-by-field with server wins and `edit_conflict` → A3, A4, A13; online price via review → A4 (`updateProduct`); client UUIDs and merges → A2, A4, B2; deletes only if unchanged → A3, A4, B2; depends-on → A2, A8, A13. §10 online-only controls → A11, B7–B9.
- **Names checked:** payload fields match between server `pos-sync-catalog.ts` / `pos-sync-purchases.ts` / `pos-sync-suppliers.ts` and the POS writers (`product_id, base, changes`; `po_id, supplier_id, items[{product_id, quantity, cost_price}], receive_now, payment`; `po_id, lines[{product_id, received_now, expiry_date}]`; `purchase_id, vendor_name, notes, items[{… new_pos_price, expiry_date}]`; `payment_id, supplier_id, amount, notes`; `supplier_id` + posSupplierBody fields). SQL parameter names match the `rpc` calls. `UndoPlan` keys match `revertOps`. `OP_LINKS` kinds match the kinds queued by the writers. `PulledTable` shape is unchanged from 1A.
- **Known limits, stated:** the pull replaces a held row only after its operation is answered; the `categories` list is a read-modify-write of `stores.menu_categories` (as online), so two tills editing categories at once can lose one edit; `product_costs` for a cashier are not kept, so a cashier's purchase screen starts a line at the last order cost or 0; batch buy prices cannot be set offline; local stock after a refusal is corrected from the undo plan and then by the next pull; supplier and purchase data (with costs) is on the PC for every role (decision 2).
