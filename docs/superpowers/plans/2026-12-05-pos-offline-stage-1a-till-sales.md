# Blink POS Offline — Stage 1A (Selling Offline) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The till (`/pos`) sells with no internet: it reads products, packs and customers from the local database, records each sale as a queued operation with a device receipt number, prints the receipt, and the server records the sale once, at the price charged.

**Architecture:** Three more tables are copied to the till (`products`, `customers`, `packs`). A sale is built on the till (totals, receipt number, receipt view), saved locally and queued as one `sale.create` operation in a single IndexedDB transaction. The server applies it with a new SQL function, `pos_complete_sale_offline`, that never refuses a sale for a business reason and returns flags (price differs, product deleted, credit limit passed) which become review items. The `/pos` page becomes a thin page so the service worker can cache its shell.

**Tech Stack:** as Stage 0 (Next.js 15, Serwist 9, Dexie 4, Vitest + fake-indexeddb; Hono + zod-openapi, Supabase, node:test, plpgsql).

**Spec:** `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md` · **Spike:** `docs/superpowers/specs/2026-12-05-pos-offline-spike-results.md` · **Stage 0 plan:** `docs/superpowers/plans/2026-12-05-pos-offline-stage-0-foundations.md`

---

## Decisions this plan makes (confirm before executing)

1. **Every till sale goes through the queue, online or offline.** One code path, and the queue's `op_id` is the only protection against saving a sale twice. Consequences:
   - Online sales are also recorded **at the price shown on the till** (from the local copy, at most ~2 minutes old). A difference from the catalog is flagged for the owner. Today the server alone decides the price.
   - **Every** till receipt gets a device number (`2-000481`), not only offline ones.
   - The spec's row "Sale made while online: unchanged" is replaced; Task 14 edits the spec.
2. **The online sale function is not touched.** `pos_complete_sale` (used by the live till today) stays as it is. The new `pos_complete_sale_offline` is a separate function, so a mistake here cannot break shops running the current build. Cost: two functions to keep in step; the migration header says so.
3. **Price check is against the catalog price at sync time.** `pos_price` changes are not logged anywhere, so "the price at the moment of the sale" cannot be known. The review text says "current catalog price".
4. **The till copy of a product has no cost fields**, for every role. The till does not need them, and the local database is shared by everyone who uses the PC.
5. **Offline + locked till = cannot sell** until Stage 1C (offline PIN). This plan adds a local "locked" flag so a cached till page cannot bypass a lock.
6. **Each operation carries who made it** (`staff_id`), fixing the Stage 0 review note that the server recorded whoever was unlocked at push time.

## Scope

In: the above. Out (later plans): review list UI, sales history marks, cancel offline → **1B**; offline PIN unlock → **1C**; debt payments, expenses → Stage 2.

## Ground rules

Same as Stage 0: work only in the worktrees `~/safwanPos-wt/pos-offline` (**POS**) and `~/blink-server-wt/pos-offline` (**SERVER**), branch `feat/pos-offline`; never push, deploy or run DDL on the cloud database (the user applies migrations); every UI text in `en`, `fr`, `ar`; no physical Tailwind classes; commit after each task with the trailer `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Server tests need dummy env vars inline (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `POS_JWT_SECRET` ≥ 32 chars).

## File map

**SERVER**
| File | Responsibility |
|---|---|
| `scripts/scratch-db.sh`, `scripts/scratch-stubs.sql` | Throwaway Postgres with every migration replayed (Task 1) |
| `supabase/migrations/20261207120000_pos_offline_sales.sql` | `pos_sales` columns, `pos_complete_sale_offline`, tombstone triggers |
| `scripts/sql/pos-offline-sale-scenarios.sql` | SQL scenarios for the function |
| `src/lib/pos-sync.ts` (+ test) | Per-operation staff |
| `src/lib/pos-sync-store.ts` | `claim` records the op's staff; `resolveStaff` |
| `src/lib/pos-sync-sales.ts` (+ test) | Payload schema, flags → issues |
| `src/lib/pos-sync-handlers.ts` | `sale.create` |
| `src/lib/pos-sellable-packs.ts` | Packs the till can sell (shared by the route and the pull) |
| `src/lib/pos-sync-pull.ts` (+ test) | Paging, `replace` tables, `products` / `customers` / `packs` |
| `src/routes/pos/sync/index.ts`, `src/validators/pos-sync.ts`, `src/routes/pos/sales/packs.ts`, `src/db/schema/pos.ts` | Wiring |

**POS**
| File | Responsibility |
|---|---|
| `src/lib/offline/types.ts`, `db.ts` | Local tables v2 |
| `src/lib/offline/till-data.ts` (+ test) | Local rows → the view models the till already uses |
| `src/lib/offline/sale.ts` (+ test) | Build a sale: totals, receipt number, payload, receipt view |
| `src/lib/offline/record-sale.ts` (+ test) | Save + queue a sale in one transaction |
| `src/lib/offline/outbox.ts`, `engine.ts`, `transport.ts` (+ tests) | `opId` / `staffId`, paged pull, `replace` |
| `src/app/sync-api/pull/route.ts` | Forward paging params |
| `src/hooks/use-till-data.ts` | Live local data for the till |
| `src/app/pos/page.tsx`, `src/components/pos/pos-page-client.tsx` | Thin page; till reads local data and records locally |
| `src/lib/offline/local-lock.ts`, `src/app/lock/lock-screen.tsx`, `src/components/auth-guard.tsx` | Local lock flag |
| `src/app/sw.ts`, `src/context/auth-context.tsx` | Cache the `/pos` shell; clear on sign-out |
| `src/locales/{en,fr,ar}/pos.json` | New texts |

---

## Task 1: Scratch database with every migration (SERVER)

`pos_complete_sale_offline` depends on the inventory trigger chain (`pos_stock_ctx`, `pos_stock_track`, `pos_stock_movements`, batches). It can only be tested on a database holding the whole schema. The script that did this before lived in a session scratchpad and is gone; this task rebuilds it **inside the repo**.

This is the one task without ready-made code: the stubs are found by replaying and fixing. It is done when the acceptance check passes.

**Files:**
- Create: `scripts/scratch-db.sh`, `scripts/scratch-stubs.sql`

- [ ] **Step 1: The script** — `scripts/scratch-db.sh`

```bash
#!/usr/bin/env bash
# Throwaway local Postgres holding the full Blink schema (never the cloud DB).
#   scripts/scratch-db.sh start        initdb + start + stubs + replay supabase/migrations/*.sql
#   scripts/scratch-db.sh psql [args]  psql into it
#   scripts/scratch-db.sh apply FILE   run one file in a single transaction
#   scripts/scratch-db.sh reset        drop everything and replay again
#   scripts/scratch-db.sh stop
set -euo pipefail
export LC_ALL=C LANG=C
BIN=${PG_BIN:-/usr/local/bin}
DIR=${SCRATCH_PG_DIR:-${TMPDIR:-/tmp}/blink-scratch-pg}
PORT=${SCRATCH_PG_PORT:-55432}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
q() { "$BIN/psql" -h "$DIR" -p "$PORT" -U postgres -d blink -v ON_ERROR_STOP=1 -q "$@"; }

replay() {
  q -f "$ROOT/scripts/scratch-stubs.sql"
  local failed=0
  for f in "$ROOT"/supabase/migrations/*.sql; do
    # Extensions the stubs stand in for, and cron jobs, are not replayed.
    if ! sed -E '/create extension.*(vector|pg_cron|pg_net)/Id' "$f" | q -1 -f - >/dev/null 2>"$DIR/last.err"; then
      failed=$((failed + 1)); echo "FAILED $(basename "$f"): $(head -1 "$DIR/last.err")"
    fi
  done
  echo "replayed $(ls "$ROOT"/supabase/migrations/*.sql | wc -l | tr -d ' ') migrations, $failed failed"
  [ "$failed" -eq 0 ]
}

case "${1:-}" in
  start)
    if [ ! -d "$DIR/base" ]; then "$BIN/initdb" -D "$DIR" -U postgres -A trust >/dev/null; fi
    "$BIN/pg_ctl" -D "$DIR" -o "-p $PORT -k $DIR" -l "$DIR/log" status >/dev/null 2>&1 || "$BIN/pg_ctl" -D "$DIR" -o "-p $PORT -k $DIR" -l "$DIR/log" start >/dev/null
    sleep 1
    "$BIN/psql" -h "$DIR" -p "$PORT" -U postgres -d postgres -Atc "select 1 from pg_database where datname='blink'" | grep -q 1 \
      || { "$BIN/createdb" -h "$DIR" -p "$PORT" -U postgres blink; replay; } ;;
  reset)
    "$BIN/dropdb" -h "$DIR" -p "$PORT" -U postgres --if-exists blink; "$BIN/createdb" -h "$DIR" -p "$PORT" -U postgres blink; replay ;;
  psql) shift; q "$@" ;;
  apply) q -1 -f "$2" ;;
  stop) "$BIN/pg_ctl" -D "$DIR" stop >/dev/null ;;
  *) echo "usage: $0 start|psql|apply FILE|reset|stop"; exit 1 ;;
esac
```
`chmod +x scripts/scratch-db.sh`

- [ ] **Step 2: The stubs** — `scripts/scratch-stubs.sql`. Start from this and add what the replay asks for:

```sql
-- What a Supabase project provides and plain Postgres does not. Only enough for the migrations to replay.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_admin') THEN CREATE ROLE supabase_admin; END IF;
END $$;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, phone text, raw_user_meta_data jsonb, created_at timestamptz DEFAULT now());
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'service_role') $$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE IF NOT EXISTS storage.buckets (id text PRIMARY KEY, name text, public boolean DEFAULT false, file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE IF NOT EXISTS storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz DEFAULT now());
CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(name, '/') $$;
CREATE SCHEMA IF NOT EXISTS realtime;
CREATE TABLE IF NOT EXISTS realtime.messages (id bigserial PRIMARY KEY, topic text, extension text, payload jsonb, event text, private boolean);
CREATE OR REPLACE FUNCTION realtime.send(payload jsonb, event text, topic text, private boolean DEFAULT true) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE OR REPLACE FUNCTION realtime.broadcast_changes(text, text, text, text, text, record, record) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE OR REPLACE FUNCTION realtime.topic() RETURNS text LANGUAGE sql STABLE AS $$ SELECT ''::text $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN CREATE PUBLICATION supabase_realtime; END IF; END $$;
-- pgvector stand-in: a vector is a real[]; distance is always 0.
CREATE DOMAIN extensions.vector AS real[];
CREATE OR REPLACE FUNCTION extensions.vector_distance(extensions.vector, extensions.vector) RETURNS double precision LANGUAGE sql IMMUTABLE AS $$ SELECT 0::double precision $$;
CREATE OPERATOR extensions.<=> (LEFTARG = extensions.vector, RIGHTARG = extensions.vector, FUNCTION = extensions.vector_distance);
CREATE SCHEMA IF NOT EXISTS cron;
CREATE OR REPLACE FUNCTION cron.schedule(text, text, text) RETURNS bigint LANGUAGE sql AS $$ SELECT 1::bigint $$;
CREATE OR REPLACE FUNCTION cron.unschedule(text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
```

- [ ] **Step 3: Replay until clean**

Run: `scripts/scratch-db.sh reset`
For each `FAILED <file>: <error>`: read the error. If the migration needs something Supabase provides (a schema, a function, a type like `vector(1536)`, an index method), add the smallest stand-in to `scratch-stubs.sql` or one more `sed` filter in `replay`; **never edit a migration**. Repeat.

**Acceptance:** `scripts/scratch-db.sh reset` prints `… migrations, 0 failed`, and
```bash
scripts/scratch-db.sh psql -Atc "select to_regprocedure('public.pos_complete_sale(uuid,uuid,uuid,jsonb,pos_payment_type,uuid,numeric,numeric,timestamptz,jsonb)') is not null, to_regclass('public.pos_stock_movements') is not null, to_regclass('public.pos_devices') is not null"
```
prints `t|t|t`.

If a migration cannot be replayed without changing it, stop and report which one and why.

- [ ] **Step 4: Commit**

```bash
git add scripts/scratch-db.sh scripts/scratch-stubs.sql
git commit -m "chore(db): scratch Postgres that replays every migration"
```

---

## Task 2: Migration — offline sale function (SERVER, scenarios first)

**Files:**
- Create: `supabase/migrations/20261207120000_pos_offline_sales.sql`, `scripts/sql/pos-offline-sale-scenarios.sql`
- Modify: `src/db/schema/pos.ts`

- [ ] **Step 1: Write the scenarios first** — `scripts/sql/pos-offline-sale-scenarios.sql`. Everything runs in one transaction that is rolled back.

```sql
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users (id) VALUES ('a0000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO users (id) VALUES ('a0000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO stores (id, owner_id, name) VALUES ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Scenario shop');
INSERT INTO store_products (id, store_id, title, price, pos_price, stock, sale_unit) VALUES
  ('c0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Milk', 120, 110, 10, 'each'),
  ('c0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000001', 'Rice', 200, NULL, 2.5, 'kg');
INSERT INTO pos_customers (id, store_id, name, balance, credit_limit) VALUES
  ('d0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000001', 'Karim', 100, 300);
SELECT pos_device_register('b0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000001', 'ua', NULL);

CREATE TEMP TABLE r (name text, v jsonb);
CREATE FUNCTION pg_temp.sale(p_id uuid, p_receipt text, p_items jsonb, p_pay pos_payment_type, p_cust uuid DEFAULT NULL, p_paid numeric DEFAULT NULL, p_disc numeric DEFAULT 0)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT pos_complete_sale_offline('b0000000-0000-0000-0000-000000000001', NULL, 'a0000000-0000-0000-0000-000000000001',
    'e0000000-0000-0000-0000-000000000001', p_id, now() - interval '3 hours', p_receipt, p_items, p_pay, p_cust, p_paid, p_disc, NULL)
$$;
CREATE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'SCENARIO FAILED: %', label; END IF; RAISE NOTICE 'ok: %', label; END $$;

-- 1. Cash sale at the catalog price: recorded, no flags, stock moves, time and number kept.
INSERT INTO r SELECT 's1', pg_temp.sale('f0000000-0000-0000-0000-000000000001', '1-000001',
  '[{"product_id":"c0000000-0000-0000-0000-000000000001","quantity":2,"price":110,"title":"Milk"}]', 'cash');
SELECT pg_temp.ok('s1 total', (SELECT (v->>'total_amount')::numeric = 220 FROM r WHERE name = 's1'));
SELECT pg_temp.ok('s1 no flags', (SELECT v->'price_diffs' = '[]'::jsonb AND v->'missing_products' = '[]'::jsonb AND (v->>'over_limit')::boolean = false FROM r WHERE name = 's1'));
SELECT pg_temp.ok('s1 stock 10 -> 8', (SELECT stock = 8 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s1 row', (SELECT receipt_no = '1-000001' AND sold_offline AND device_id = 'e0000000-0000-0000-0000-000000000001'
  AND sale_date < now() - interval '2 hours' AND amount_paid = 220 FROM pos_sales WHERE id = 'f0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s1 movement logged', (SELECT count(*) = 1 FROM pos_stock_movements WHERE ref_type = 'sale' AND ref_id = 'f0000000-0000-0000-0000-000000000001'));

-- 2. The same sale again: answered as a duplicate, nothing moves.
INSERT INTO r SELECT 's2', pg_temp.sale('f0000000-0000-0000-0000-000000000001', '1-000001',
  '[{"product_id":"c0000000-0000-0000-0000-000000000001","quantity":2,"price":110,"title":"Milk"}]', 'cash');
SELECT pg_temp.ok('s2 duplicate', (SELECT (v->>'duplicate')::boolean AND v->>'receipt_no' = '1-000001' FROM r WHERE name = 's2'));
SELECT pg_temp.ok('s2 stock still 8', (SELECT stock = 8 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000001'));

-- 3. Charged price differs from the catalog: recorded at the charged price, flagged.
INSERT INTO r SELECT 's3', pg_temp.sale('f0000000-0000-0000-0000-000000000003', '1-000002',
  '[{"product_id":"c0000000-0000-0000-0000-000000000001","quantity":1,"price":100,"title":"Milk"}]', 'card');
SELECT pg_temp.ok('s3 charged price kept', (SELECT price = 100 FROM pos_sale_items WHERE sale_id = 'f0000000-0000-0000-0000-000000000003'));
SELECT pg_temp.ok('s3 flagged', (SELECT jsonb_array_length(v->'price_diffs') = 1 AND (v->'price_diffs'->0->>'catalog')::numeric = 110 FROM r WHERE name = 's3'));

-- 4. Sold past zero by weight: allowed, warning returned.
INSERT INTO r SELECT 's4', pg_temp.sale('f0000000-0000-0000-0000-000000000004', '1-000003',
  '[{"product_id":"c0000000-0000-0000-0000-000000000002","quantity":3.25,"price":200,"title":"Rice"}]', 'cash');
SELECT pg_temp.ok('s4 stock negative', (SELECT stock = -0.75 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000002'));
SELECT pg_temp.ok('s4 warning', (SELECT jsonb_array_length(v->'warnings') = 1 FROM r WHERE name = 's4'));

-- 5. Product deleted since: the line is kept by its title, flagged, no stock touched.
INSERT INTO r SELECT 's5', pg_temp.sale('f0000000-0000-0000-0000-000000000005', '1-000004',
  '[{"product_id":"c0000000-0000-0000-0000-00000000dead","quantity":1,"price":50,"title":"Old sweet"},{"product_id":"c0000000-0000-0000-0000-000000000001","quantity":1,"price":110,"title":"Milk"}]', 'cash');
SELECT pg_temp.ok('s5 two lines, one orphan', (SELECT count(*) = 2 AND count(*) FILTER (WHERE product_id IS NULL AND product_title = 'Old sweet') = 1 FROM pos_sale_items WHERE sale_id = 'f0000000-0000-0000-0000-000000000005'));
SELECT pg_temp.ok('s5 flagged, total 160', (SELECT jsonb_array_length(v->'missing_products') = 1 AND (v->>'total_amount')::numeric = 160 FROM r WHERE name = 's5'));

-- 6. Credit over the limit: recorded, balance moves, flagged (the online function would refuse).
INSERT INTO r SELECT 's6', pg_temp.sale('f0000000-0000-0000-0000-000000000006', '1-000005',
  '[{"product_id":"c0000000-0000-0000-0000-000000000001","quantity":3,"price":110,"title":"Milk"}]', 'credit', 'd0000000-0000-0000-0000-000000000001', 30);
SELECT pg_temp.ok('s6 over limit', (SELECT (v->>'over_limit')::boolean AND (v->>'debt')::numeric = 300 FROM r WHERE name = 's6'));
SELECT pg_temp.ok('s6 balance 100 -> 400', (SELECT balance = 400 FROM pos_customers WHERE id = 'd0000000-0000-0000-0000-000000000001'));

-- 7. Credit to a customer deleted since: sale kept without a customer, flagged with the unattached debt.
INSERT INTO r SELECT 's7', pg_temp.sale('f0000000-0000-0000-0000-000000000007', '1-000006',
  '[{"product_id":"c0000000-0000-0000-0000-000000000001","quantity":1,"price":110,"title":"Milk"}]', 'credit', 'd0000000-0000-0000-0000-00000000dead', 0);
SELECT pg_temp.ok('s7 customer missing', (SELECT (v->>'customer_missing')::boolean AND (v->>'debt')::numeric = 110 FROM r WHERE name = 's7'));
SELECT pg_temp.ok('s7 sale has no customer', (SELECT customer_id IS NULL FROM pos_sales WHERE id = 'f0000000-0000-0000-0000-000000000007'));

-- 8. A pack sold from the till's snapshot: contents leave stock, pack id kept only if the pack exists.
INSERT INTO r SELECT 's8', pg_temp.sale('f0000000-0000-0000-0000-000000000008', '1-000007',
  '[{"pack_id":"90000000-0000-0000-0000-000000000001","quantity":2,"price":300,"name":"Breakfast","items":[{"product_id":"c0000000-0000-0000-0000-000000000001","name":"Milk","quantity":1,"free_qty":1}]}]', 'cash');
SELECT pg_temp.ok('s8 stock 2 -> -2', (SELECT stock = -2 FROM store_products WHERE id = 'c0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('s8 pack line', (SELECT pack_id IS NULL AND product_title = 'Breakfast' AND quantity = 2 AND price = 300 AND jsonb_array_length(pack_items) = 1 FROM pos_sale_items WHERE sale_id = 'f0000000-0000-0000-0000-000000000008'));

-- 9. A receipt number already used: the sale is still saved, renumbered and flagged.
INSERT INTO r SELECT 's9', pg_temp.sale('f0000000-0000-0000-0000-000000000009', '1-000001',
  '[{"product_id":"c0000000-0000-0000-0000-000000000002","quantity":1,"price":200,"title":"Rice"}]', 'cash');
SELECT pg_temp.ok('s9 renumbered', (SELECT (v->>'renumbered')::boolean AND v->>'receipt_no' = '1-000001-F000' FROM r WHERE name = 's9'));

-- 10. Discount and totals follow the online rules.
INSERT INTO r SELECT 's10', pg_temp.sale('f0000000-0000-0000-0000-000000000010', '1-000008',
  '[{"product_id":"c0000000-0000-0000-0000-000000000002","quantity":0.35,"price":249.99,"title":"Rice"}]', 'cash', NULL, NULL, 1000);
SELECT pg_temp.ok('s10 line rounded, discount clamped', (SELECT (v->>'total_amount')::numeric = 87.50 AND (v->>'discount')::numeric = 87.50 AND (v->>'final_amount')::numeric = 0 FROM r WHERE name = 's10'));

-- 11. Malformed operations are refused with a POS| error.
DO $$ BEGIN
  PERFORM pos_complete_sale_offline('b0000000-0000-0000-0000-000000000001', NULL, NULL, 'e0000000-0000-0000-0000-000000000001',
    'f0000000-0000-0000-0000-000000000011', now(), '1-000009', '[]'::jsonb, 'cash');
  RAISE EXCEPTION 'SCENARIO FAILED: empty cart accepted';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE 'POS|empty_cart|%' THEN RAISE; END IF;
  RAISE NOTICE 'ok: s11 empty cart refused';
END $$;

ROLLBACK;
```

If the scratch schema rejects the `stores` or `users` inserts for a missing NOT NULL column, add the column with a dummy value to those two inserts only; the scenarios themselves do not change.

- [ ] **Step 2: Run, expect failure**

Run: `scripts/scratch-db.sh start && scripts/scratch-db.sh psql -f scripts/sql/pos-offline-sale-scenarios.sql`
Expected: `ERROR: function pos_complete_sale_offline(...) does not exist`.

- [ ] **Step 3: The migration** — `supabase/migrations/20261207120000_pos_offline_sales.sql`

```sql
-- Blink POS — offline sales (stage 1A). Handler: src/lib/pos-sync-handlers.ts "sale.create".
--
-- pos_complete_sale_offline records a sale the till already made. Unlike pos_complete_sale
-- (the online till, NOT changed here) it NEVER refuses a sale for a business reason: the
-- customer has left with the goods. It keeps the price charged, the time it happened and the
-- number printed on the receipt, and returns flags the route turns into review items.
--
-- KEEP IN STEP WITH pos_complete_sale (latest: 20261205170100_pos_inventory_callers.sql): totals,
-- discount clamp, credit arithmetic, the pos_stock_ctx / stock update / cost read-back sequence
-- and the pos_sale_items columns are copied from it. scripts/sql/pos-offline-sale-scenarios.sql
-- checks this function; run it after changing either one.

ALTER TABLE public.pos_sales
  ADD COLUMN IF NOT EXISTS device_id uuid REFERENCES public.pos_devices(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sold_offline boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS synced_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_pos_sales_device ON public.pos_sales (device_id) WHERE device_id IS NOT NULL;

-- Tills keep a copy of products and customers: remember deletes so they can drop them.
DROP TRIGGER IF EXISTS trg_store_products_tombstone ON public.store_products;
CREATE TRIGGER trg_store_products_tombstone AFTER DELETE ON public.store_products
  FOR EACH ROW EXECUTE FUNCTION public.pos_tombstone();
DROP TRIGGER IF EXISTS trg_pos_customers_tombstone ON public.pos_customers;
CREATE TRIGGER trg_pos_customers_tombstone AFTER DELETE ON public.pos_customers
  FOR EACH ROW EXECUTE FUNCTION public.pos_tombstone();

CREATE OR REPLACE FUNCTION public.pos_complete_sale_offline(
  p_store_id      uuid,
  p_staff_id      uuid,
  p_actor_user_id uuid,
  p_device_id     uuid,
  p_sale_id       uuid,          -- generated on the till; also the idempotency key
  p_occurred_at   timestamptz,   -- when the sale happened (already corrected for a wrong till clock)
  p_receipt_no    text,          -- printed on the receipt: "<till code>-<counter>"
  p_items         jsonb,         -- [{ product_id, quantity, price, title }
                                 --  | { pack_id, quantity, price, name, items:[{product_id, name, quantity, free_qty}] }]
  p_payment_type  pos_payment_type,
  p_customer_id   uuid DEFAULT NULL,
  p_amount_paid   numeric DEFAULT NULL,
  p_discount      numeric DEFAULT 0,
  p_due_date      timestamptz DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_existing         pos_sales%ROWTYPE;
  v_total            numeric := 0;
  v_discount         numeric;
  v_final            numeric;
  v_paid             numeric;
  v_debt             numeric;
  v_cust_balance     numeric;
  v_cust_limit       numeric;
  v_customer         uuid := NULL;
  v_customer_missing boolean := false;
  v_over_limit       boolean := false;
  v_receipt          text := p_receipt_no;
  v_renumbered       boolean := false;
  v_lines            jsonb;
  v_costs            jsonb;
  v_stock_before     jsonb;
  v_warnings         jsonb;
  v_price_diffs      jsonb;
  v_missing          jsonb;
BEGIN
  -- Already recorded (a push repeated after a lost answer): say so, change nothing.
  SELECT * INTO v_existing FROM pos_sales WHERE id = p_sale_id;
  IF FOUND THEN
    IF v_existing.store_id <> p_store_id THEN
      RAISE EXCEPTION 'POS|sale_id_conflict|This sale id is already used.';
    END IF;
    RETURN jsonb_build_object('sale_id', v_existing.id, 'receipt_no', v_existing.receipt_no, 'duplicate', true);
  END IF;

  -- Only a malformed operation is refused (our till never sends one).
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'POS|empty_cart|Cart is empty';
  END IF;
  IF p_receipt_no IS NULL OR btrim(p_receipt_no) = '' THEN
    RAISE EXCEPTION 'POS|invalid_line|The sale has no receipt number.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) e
    WHERE (e->>'quantity') IS NULL OR (e->>'quantity')::numeric <= 0
       OR (e->>'price') IS NULL OR (e->>'price')::numeric < 0
  ) THEN
    RAISE EXCEPTION 'POS|invalid_quantity|Every line needs a quantity above zero and a price.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) e
    WHERE (e->>'product_id' IS NULL) = (e->>'pack_id' IS NULL)
  ) THEN
    RAISE EXCEPTION 'POS|invalid_line|Each line needs a product or a pack.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) e
    WHERE e->>'pack_id' IS NOT NULL AND (e->>'quantity')::numeric <> trunc((e->>'quantity')::numeric)
  ) THEN
    RAISE EXCEPTION 'POS|invalid_quantity|Packs are sold whole.';
  END IF;

  -- The products of this store the sale touches: loose units + pack contents ((qty + free) x packs).
  -- Rows are locked in id order. A product that no longer exists is simply absent from v_lines.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'product_id', l.id, 'demand', l.demand, 'title', l.title, 'stock', l.stock, 'catalog_price', l.catalog_price
         ) ORDER BY l.id), '[]'::jsonb)
    INTO v_lines
  FROM (
    SELECT sp.id, sp.title, sp.stock, round(coalesce(sp.pos_price, sp.price), 2) AS catalog_price, d.qty AS demand
    FROM store_products sp
    JOIN (
      SELECT u.product_id, sum(u.qty) AS qty
      FROM (
        SELECT (e->>'product_id')::uuid AS product_id, round((e->>'quantity')::numeric, 3) AS qty
          FROM jsonb_array_elements(p_items) e
         WHERE e->>'product_id' IS NOT NULL
        UNION ALL
        SELECT (pi->>'product_id')::uuid,
               ((pi->>'quantity')::numeric + coalesce((pi->>'free_qty')::numeric, 0)) * (e->>'quantity')::numeric
          FROM jsonb_array_elements(p_items) e
          CROSS JOIN LATERAL jsonb_array_elements(coalesce(e->'items', '[]'::jsonb)) pi
         WHERE e->>'pack_id' IS NOT NULL AND pi->>'product_id' IS NOT NULL
      ) u
      GROUP BY u.product_id
    ) d ON d.product_id = sp.id
    WHERE sp.store_id = p_store_id
    ORDER BY sp.id
    FOR UPDATE OF sp
  ) l;

  -- Totals from what the till charged: each line rounded, then summed (same as the online till).
  SELECT coalesce(sum(round(round((e->>'price')::numeric, 2) * round((e->>'quantity')::numeric, 3), 2)), 0)
    INTO v_total
    FROM jsonb_array_elements(p_items) e;

  v_discount := least(round(greatest(coalesce(p_discount, 0), 0), 2), v_total);
  v_final    := round(v_total - v_discount, 2);
  IF p_payment_type = 'credit' THEN
    v_paid := least(round(greatest(coalesce(p_amount_paid, 0), 0), 2), v_final);
  ELSE
    v_paid := v_final;
  END IF;
  v_debt := round(v_final - v_paid, 2);

  -- Credit: the debt goes on the customer when they still exist. Over the limit is a flag, not an error.
  IF p_payment_type = 'credit' THEN
    IF p_customer_id IS NOT NULL THEN
      SELECT balance, credit_limit INTO v_cust_balance, v_cust_limit
        FROM pos_customers WHERE id = p_customer_id AND store_id = p_store_id FOR UPDATE;
      IF FOUND THEN
        v_customer := p_customer_id;
        v_over_limit := v_cust_limit IS NOT NULL AND v_debt > 0
                        AND round(round(v_cust_balance, 2) + v_debt, 2) > round(v_cust_limit, 2);
      ELSE
        v_customer_missing := true;
      END IF;
    ELSE
      v_customer_missing := true;
    END IF;
  END IF;

  -- The printed number is kept. Only if another sale of this store already has it (should not
  -- happen: the till code is unique per store) is a suffix added, so the sale is never lost.
  IF EXISTS (SELECT 1 FROM pos_sales WHERE store_id = p_store_id AND receipt_no = v_receipt) THEN
    v_receipt := v_receipt || '-' || upper(substr(replace(p_sale_id::text, '-', ''), 1, 4));
    v_renumbered := true;
  END IF;

  INSERT INTO pos_sales (id, store_id, staff_id, actor_user_id, customer_id, total_amount, discount,
                         payment_type, amount_paid, due_date, sale_date, receipt_no,
                         device_id, sold_offline, synced_at)
  VALUES (p_sale_id, p_store_id, p_staff_id, p_actor_user_id, v_customer, v_total, v_discount,
          p_payment_type, v_paid, CASE WHEN v_debt > 0 THEN p_due_date ELSE NULL END,
          least(coalesce(p_occurred_at, now()), now()), v_receipt,
          p_device_id, true, now());

  PERFORM pos_stock_ctx(jsonb_build_object('reason', 'sale', 'ref_type', 'sale', 'ref_id', p_sale_id,
                                           'staff', p_staff_id, 'actor', p_actor_user_id));
  UPDATE store_products sp SET stock = round(sp.stock - (x->>'demand')::numeric, 3)
    FROM jsonb_array_elements(v_lines) x
   WHERE sp.id = (x->>'product_id')::uuid AND sp.store_id = p_store_id;
  PERFORM pos_stock_ctx('{}'::jsonb);

  -- What the batches said each product cost (expiry first, then oldest).
  SELECT coalesce(jsonb_object_agg(m.product_id::text, jsonb_build_object(
           'demand', -m.qty_change, 'unknown', m.unknown_cost_qty, 'uncosted', m.uncosted_qty,
           'avg', CASE WHEN (-m.qty_change - m.unknown_cost_qty - m.uncosted_qty) > 0
                       THEN round(m.cost_total / (-m.qty_change - m.unknown_cost_qty - m.uncosted_qty), 2) END,
           'after', m.qty_after, 'title', m.product_title)), '{}'::jsonb)
    INTO v_costs
    FROM pos_stock_movements m WHERE m.ref_type = 'sale' AND m.ref_id = p_sale_id;
  SELECT coalesce(jsonb_agg(jsonb_build_object('product_id', t.k, 'title', t.v->>'title', 'stock_after', (t.v->>'after')::numeric)), '[]'::jsonb)
    INTO v_warnings FROM jsonb_each(v_costs) AS t(k, v) WHERE (t.v->>'after')::numeric < 0;

  -- Product lines, one per till line. A deleted product keeps its title and has no cost.
  INSERT INTO pos_sale_items (store_id, sale_id, product_id, product_title, quantity, price, discount,
                              unit_cost, uncosted_qty, unknown_cost_qty)
  SELECT p_store_id, p_sale_id, (v.x->>'product_id')::uuid,
         coalesce(nullif(btrim(e->>'title'), ''), v.x->>'title', 'Deleted product'),
         round((e->>'quantity')::numeric, 3), round((e->>'price')::numeric, 2), 0,
         (cc.c->>'avg')::numeric,
         CASE WHEN v.x IS NULL THEN round((e->>'quantity')::numeric, 3)
              ELSE coalesce(round((cc.c->>'uncosted')::numeric * round((e->>'quantity')::numeric, 3) / nullif((cc.c->>'demand')::numeric, 0), 3), 0) END,
         CASE WHEN v.x IS NULL THEN 0
              ELSE coalesce(round((cc.c->>'unknown')::numeric * round((e->>'quantity')::numeric, 3) / nullif((cc.c->>'demand')::numeric, 0), 3), 0) END
    FROM jsonb_array_elements(p_items) e
    LEFT JOIN LATERAL (SELECT x FROM jsonb_array_elements(v_lines) x WHERE x->>'product_id' = e->>'product_id' LIMIT 1) v ON true
    CROSS JOIN LATERAL (SELECT v_costs -> (e->>'product_id') AS c) cc
   WHERE e->>'product_id' IS NOT NULL;

  -- Pack lines from the till's snapshot of the pack. pack_id is kept only while the pack exists.
  INSERT INTO pos_sale_items (store_id, sale_id, product_id, pack_id, product_title, quantity, price, discount,
                              unit_cost, unknown_cost_qty, pack_items)
  SELECT p_store_id, p_sale_id, NULL,
         (SELECT sp.id FROM store_packs sp WHERE sp.id = (e->>'pack_id')::uuid AND sp.store_id = p_store_id),
         coalesce(nullif(btrim(e->>'name'), ''), 'Pack'),
         (e->>'quantity')::numeric, round((e->>'price')::numeric, 2), 0,
         (SELECT round(coalesce(sum(((pi->>'quantity')::numeric + coalesce((pi->>'free_qty')::numeric, 0))
                           * coalesce((v_costs -> (pi->>'product_id') ->> 'avg')::numeric, 0)), 0), 2)
            FROM jsonb_array_elements(coalesce(e->'items', '[]'::jsonb)) pi),
         CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(e->'items', '[]'::jsonb)) pi
                            WHERE coalesce((v_costs -> (pi->>'product_id') ->> 'unknown')::numeric, 0)
                                + coalesce((v_costs -> (pi->>'product_id') ->> 'uncosted')::numeric, 0) > 0
                               OR (v_costs -> (pi->>'product_id')) IS NULL)
              THEN (e->>'quantity')::numeric ELSE 0 END,
         coalesce((SELECT jsonb_agg(jsonb_build_object(
                     'product_id', pi->>'product_id', 'name', pi->>'name', 'quantity', (pi->>'quantity')::numeric,
                     'free_qty', coalesce((pi->>'free_qty')::numeric, 0),
                     'unit_cost', coalesce((v_costs -> (pi->>'product_id') ->> 'avg')::numeric, 0)))
                     FROM jsonb_array_elements(coalesce(e->'items', '[]'::jsonb)) pi), '[]'::jsonb)
    FROM jsonb_array_elements(p_items) e
   WHERE e->>'pack_id' IS NOT NULL;

  IF v_customer IS NOT NULL AND v_debt > 0 THEN
    UPDATE pos_customers SET balance = round(balance + v_debt, 2) WHERE id = v_customer;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('product_id', x->>'product_id', 'before', (x->>'stock')::numeric)), '[]'::jsonb)
    INTO v_stock_before FROM jsonb_array_elements(v_lines) x;

  -- Flags for the owner's review list.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'product_id', e->>'product_id', 'title', coalesce(nullif(btrim(e->>'title'), ''), v.x->>'title'),
           'charged', round((e->>'price')::numeric, 2), 'catalog', (v.x->>'catalog_price')::numeric,
           'quantity', round((e->>'quantity')::numeric, 3))), '[]'::jsonb)
    INTO v_price_diffs
    FROM jsonb_array_elements(p_items) e
    JOIN LATERAL (SELECT x FROM jsonb_array_elements(v_lines) x WHERE x->>'product_id' = e->>'product_id' LIMIT 1) v ON true
   WHERE e->>'product_id' IS NOT NULL
     AND round((e->>'price')::numeric, 2) <> (v.x->>'catalog_price')::numeric;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'title', coalesce(nullif(btrim(e->>'title'), ''), 'Deleted product'),
           'quantity', round((e->>'quantity')::numeric, 3), 'price', round((e->>'price')::numeric, 2))), '[]'::jsonb)
    INTO v_missing
    FROM jsonb_array_elements(p_items) e
   WHERE e->>'product_id' IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_lines) x WHERE x->>'product_id' = e->>'product_id');

  RETURN jsonb_build_object(
    'sale_id', p_sale_id, 'receipt_no', v_receipt, 'duplicate', false,
    'total_amount', v_total, 'discount', v_discount, 'final_amount', v_final,
    'amount_paid', v_paid, 'debt', v_debt,
    'stock_before', v_stock_before, 'warnings', v_warnings,
    'price_diffs', v_price_diffs, 'missing_products', v_missing,
    'over_limit', v_over_limit,
    'balance_after', CASE WHEN v_customer IS NOT NULL THEN round(round(v_cust_balance, 2) + v_debt, 2) END,
    'credit_limit', v_cust_limit,
    'customer_missing', v_customer_missing, 'renumbered', v_renumbered
  );
END $$;

REVOKE EXECUTE ON FUNCTION public.pos_complete_sale_offline(uuid, uuid, uuid, uuid, uuid, timestamptz, text, jsonb, pos_payment_type, uuid, numeric, numeric, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_complete_sale_offline(uuid, uuid, uuid, uuid, uuid, timestamptz, text, jsonb, pos_payment_type, uuid, numeric, numeric, timestamptz)
  TO service_role;

NOTIFY pgrst, 'reload schema';
```

- [ ] **Step 4: Run the scenarios, expect every `ok:` line**

```bash
scripts/scratch-db.sh apply supabase/migrations/20261207120000_pos_offline_sales.sql
scripts/scratch-db.sh apply supabase/migrations/20261207120000_pos_offline_sales.sql   # idempotent
scripts/scratch-db.sh psql -f scripts/sql/pos-offline-sale-scenarios.sql 2>&1 | grep -E "ok:|FAILED|ERROR"
```
Expected: 22 `ok:` lines, no `FAILED`, no `ERROR`. Scenario 8 expects the stock of Milk to be 2 before it (10 − 2 − 1 − 1 − 3 − 1 from scenarios 1, 3, 5, 6 and 7) and −2 after (two packs of 1 + 1 free); if an earlier scenario was changed, fix the number, not the function.

- [ ] **Step 5: Drizzle mirror** — in `src/db/schema/pos.ts`, inside `posSales`, after `refundCredit`:

```ts
    // Offline (20261207120000): recorded by pos_complete_sale_offline from a till's queue.
    deviceId: uuid("device_id").references((): AnyPgColumn => posDevices.id, { onDelete: "set null" }),
    soldOffline: boolean("sold_offline").notNull().default(false),
    syncedAt: ts("synced_at"),
```

- [ ] **Step 6: Typecheck, commit**

```bash
npm run typecheck
git add -A && git commit -m "feat(pos-sync): pos_complete_sale_offline (charged prices, flags, never refuses) + scenarios"
```

---

## Task 3: Each operation carries who made it (SERVER, test first)

**Files:**
- Modify: `src/lib/pos-sync.ts`, `src/lib/pos-sync.test.ts`, `src/lib/pos-sync-store.ts`, `src/validators/pos-sync.ts`, `src/routes/pos/sync/index.ts`

- [ ] **Step 1: Failing tests** — in `src/lib/pos-sync.test.ts`, change the `deps()` helper's `ctx` line to `ctx: { storeId: "s", deviceId: "d", actorUserId: "u" },`, add `resolveStaff: async (id) => ({ staffId: id ?? null, staffRole: id ? "cashier" : null }),` to it, and add:

```ts
  it("gives each operation the staff member who made it, not who is unlocked now", async () => {
    const seen: [string | null, string | null][] = [];
    const d = deps();
    d.handlers["who"] = async (ctx) => {
      seen.push([ctx.staffId, ctx.staffRole]);
      return { status: "applied" };
    };
    const claimed: (string | null)[] = [];
    d.claim = async (_op, _at, staffId) => {
      claimed.push(staffId);
      return { state: "new" };
    };
    await runOps([{ ...op(1, "who"), staff_id: "staff-a" }, { ...op(2, "who"), staff_id: null }], d);
    assert.deepEqual(seen, [["staff-a", "cashier"], [null, null]]);
    assert.deepEqual(claimed, ["staff-a", null]);
  });
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync.test.ts` → type errors / the new test fails.

- [ ] **Step 3: Implement** — `src/lib/pos-sync.ts`:

```ts
import type { PosStaffRole } from "./pos-auth";
```
`SyncOp` gains:
```ts
  /** Who was unlocked on the till when it happened (null = the owner). Absent on stage 0 tills. */
  staff_id?: string | null;
```
`OpContext`: replace the `staffId` member with
```ts
  /** The staff member who made the operation (null = the owner, or a staff member deleted since). */
  staffId: string | null;
  staffRole: PosStaffRole | null;
```
`RunDeps`: `ctx: Omit<OpContext, "opId" | "occurredAt" | "staffId" | "staffRole">;`, `claim(op: SyncOp, occurredAt: string, staffId: string | null): Promise<ClaimResult>;`, and
```ts
  /** The op's author as this store knows them now. `undefined` = the op named nobody: use the session. */
  resolveStaff(staffId: string | null | undefined): Promise<{ staffId: string | null; staffRole: PosStaffRole | null }>;
```
In `runOps`, inside the loop, before the claim:
```ts
    let who: { staffId: string | null; staffRole: PosStaffRole | null };
    try {
      who = await deps.resolveStaff(op.staff_id);
    } catch (e) {
      console.error("[pos sync] staff lookup failed", op.op_id, e instanceof Error ? e.message : e);
      retryFrom(i);
      break;
    }
```
pass `who.staffId` as the third argument of `deps.claim(...)`, and call the handler with `{ ...deps.ctx, ...who, opId: op.op_id, occurredAt }`.

`src/lib/pos-sync-store.ts`: `opStore(storeId, deviceId, actorUserId: string)`; `claim(op, occurredAt, staffId)` inserts `staff_id: staffId, actor_user_id: actorUserId`. Add:

```ts
/** Who made an operation. Staff are looked up once per request; a deleted staff member becomes null (the owner's books). */
export function staffResolver(storeId: string, session: { id: string; role: PosStaffRole } | null) {
  const cache = new Map<string, { staffId: string | null; staffRole: PosStaffRole | null }>();
  return async (staffId: string | null | undefined) => {
    if (staffId === undefined) return { staffId: session?.id ?? null, staffRole: session?.role ?? null };
    if (staffId === null) return { staffId: null, staffRole: null };
    const hit = cache.get(staffId);
    if (hit) return hit;
    const { data, error } = await supabaseAdmin.from("pos_staff").select("id, role").eq("id", staffId).eq("store_id", storeId).maybeSingle();
    if (error) throw new Error(error.message);
    const who = data ? { staffId: data.id as string, staffRole: data.role as PosStaffRole } : { staffId: null, staffRole: null };
    cache.set(staffId, who);
    return who;
  };
}
```
(import `PosStaffRole` from `./pos-auth`).

`src/validators/pos-sync.ts`: add `staff_id: z.string().uuid().nullable().optional(),` to the `op` object.

`src/routes/pos/sync/index.ts` push handler: replace the `actor` / `runOps` block with

```ts
    const results = await runOps(body.ops, {
      handlers: SYNC_HANDLERS,
      ctx: { storeId, deviceId: device.id, actorUserId: c.get("userId") },
      serverNow,
      deviceNow: body.device_now,
      resolveStaff: staffResolver(storeId, staff ? { id: staff.id, role: staff.role } : null),
      ...opStore(storeId, device.id, c.get("userId")),
    });
```

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx tsx --test src/lib/pos-sync.test.ts && npm run typecheck
git add -A && git commit -m "feat(pos-sync): operations carry the staff member who made them"
```
Expected: 13 tests pass (12 + 1).

---

## Task 4: The `sale.create` handler (SERVER, test first)

**Files:**
- Create: `src/lib/pos-sync-sales.ts`, `src/lib/pos-sync-sales.test.ts`
- Modify: `src/lib/pos-sync-handlers.ts`

- [ ] **Step 1: Failing tests** — `src/lib/pos-sync-sales.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { saleCreatePayload, saleOutcome, type OfflineSaleResult } from "./pos-sync-sales";

const base: OfflineSaleResult = {
  sale_id: "f0000000-0000-4000-8000-000000000001",
  receipt_no: "2-000481",
  duplicate: false,
  total_amount: 220,
  discount: 0,
  final_amount: 220,
  amount_paid: 220,
  debt: 0,
  stock_before: [],
  warnings: [],
  price_diffs: [],
  missing_products: [],
  over_limit: false,
  balance_after: null,
  credit_limit: null,
  customer_missing: false,
  renumbered: false,
};
const at = { occurredAt: "2026-12-06T10:00:00.000Z", serverNow: new Date("2026-12-06T11:00:00.000Z"), blockHours: 72 };

describe("pos-sync-sales", () => {
  it("accepts a product line and a pack line, refuses a line that is both or neither", () => {
    const ok = saleCreatePayload.safeParse({
      sale_id: base.sale_id,
      receipt_no: "2-000481",
      payment_type: "cash",
      items: [
        { product_id: "c0000000-0000-4000-8000-000000000001", quantity: 0.35, price: 249.99, title: "Rice" },
        { pack_id: "90000000-0000-4000-8000-000000000001", quantity: 2, price: 300, name: "Breakfast", items: [{ product_id: "c0000000-0000-4000-8000-000000000001", name: "Milk", quantity: 1, free_qty: 1 }] },
      ],
    });
    assert.equal(ok.success, true);
    const bad = saleCreatePayload.safeParse({ sale_id: base.sale_id, receipt_no: "2-000481", payment_type: "cash", items: [{ quantity: 1, price: 1, title: "x" }] });
    assert.equal(bad.success, false);
    assert.equal(saleCreatePayload.safeParse({ sale_id: base.sale_id, receipt_no: "481", payment_type: "cash", items: [] }).success, false);
  });

  it("a clean sale is applied with no review item", () => {
    const o = saleOutcome(base, at);
    assert.equal(o.status, "applied");
    assert.deepEqual(o.issues, []);
    assert.deepEqual(o.result, { sale_id: base.sale_id, receipt_no: "2-000481" });
  });

  it("an answer for a sale already recorded is applied quietly", () => {
    assert.equal(saleOutcome({ ...base, duplicate: true }, at).status, "applied");
  });

  it("flags a price that differs, a deleted product, a passed credit limit and a missing customer", () => {
    const o = saleOutcome(
      {
        ...base,
        price_diffs: [{ product_id: "p", title: "Milk", charged: 100, catalog: 110, quantity: 1 }],
        missing_products: [{ title: "Old sweet", quantity: 1, price: 50 }],
        over_limit: true,
        balance_after: 400,
        credit_limit: 300,
      },
      at
    );
    assert.equal(o.status, "review");
    assert.deepEqual(o.issues!.map((i) => i.kind), ["price_differs", "product_deleted", "credit_limit_passed"]);
    assert.ok(o.issues!.every((i) => i.severity === "review" && i.details.receipt_no === "2-000481"));
    const m = saleOutcome({ ...base, customer_missing: true, debt: 110 }, at);
    assert.deepEqual(m.issues!.map((i) => [i.kind, i.details.debt]), [["customer_missing", 110]]);
  });

  it("a renumbered receipt is information only", () => {
    const o = saleOutcome({ ...base, renumbered: true, receipt_no: "1-000001-F000" }, at);
    assert.equal(o.status, "applied");
    assert.deepEqual(o.issues!.map((i) => [i.kind, i.severity]), [["receipt_renumbered", "info"]]);
  });

  it("flags a sale that waited longer than the offline limit", () => {
    const o = saleOutcome(base, { ...at, occurredAt: "2026-12-01T10:00:00.000Z" });
    assert.equal(o.status, "review");
    assert.equal(o.issues![0].kind, "late_offline");
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync-sales.test.ts` → `Cannot find module './pos-sync-sales'`.

- [ ] **Step 3: Implement** — `src/lib/pos-sync-sales.ts`

```ts
// Blink POS offline sync — the "sale.create" operation: its payload and how the SQL result
// (pos_complete_sale_offline) becomes an outcome with review items. Pure; the handler is in pos-sync-handlers.ts.
import { z } from "zod";
import type { OpIssue, OpOutcome } from "./pos-sync";

const uuid = z.string().uuid();
const productLine = z
  .object({
    product_id: uuid,
    quantity: z.number().positive().finite(),
    price: z.number().nonnegative().finite(),
    title: z.string().max(300).default(""),
  })
  .strict();
const packLine = z
  .object({
    pack_id: uuid,
    quantity: z.number().int().positive(),
    price: z.number().nonnegative().finite(),
    name: z.string().max(300).default(""),
    items: z.array(z.object({ product_id: uuid, name: z.string().max(300).default(""), quantity: z.number().nonnegative(), free_qty: z.number().nonnegative().default(0) })).max(100),
  })
  .strict();

/** What the till sends for one sale. Prices are what it charged; titles and pack contents are what it showed. */
export const saleCreatePayload = z.object({
  sale_id: uuid,
  receipt_no: z.string().regex(/^\d{1,4}-\d{6,}$/, "receipt number must be <till>-<counter>"),
  items: z.array(z.union([productLine, packLine])).min(1).max(500),
  payment_type: z.enum(["cash", "card", "credit"]),
  customer_id: uuid.nullable().optional(),
  amount_paid: z.number().nonnegative().finite().optional(),
  discount: z.number().nonnegative().finite().optional(),
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export type SaleCreatePayload = z.infer<typeof saleCreatePayload>;

/** The jsonb pos_complete_sale_offline returns. A duplicate answer carries only the first three fields. */
export interface OfflineSaleResult {
  sale_id: string;
  receipt_no: string;
  duplicate: boolean;
  total_amount?: number;
  discount?: number;
  final_amount?: number;
  amount_paid?: number;
  debt?: number;
  stock_before?: { product_id: string; before: number }[];
  warnings?: { product_id: string; title: string | null; stock_after: number }[];
  price_diffs?: { product_id: string; title: string | null; charged: number; catalog: number; quantity: number }[];
  missing_products?: { title: string; quantity: number; price: number }[];
  over_limit?: boolean;
  balance_after?: number | null;
  credit_limit?: number | null;
  customer_missing?: boolean;
  renumbered?: boolean;
}

export function saleOutcome(r: OfflineSaleResult, ctx: { occurredAt: string; serverNow: Date; blockHours: number }): OpOutcome {
  const result = { sale_id: r.sale_id, receipt_no: r.receipt_no };
  if (r.duplicate) return { status: "applied", result, issues: [] };

  const about = { sale_id: r.sale_id, receipt_no: r.receipt_no, final_amount: r.final_amount ?? 0 };
  const issues: OpIssue[] = [];
  if (r.price_diffs?.length) issues.push({ kind: "price_differs", severity: "review", details: { ...about, lines: r.price_diffs } });
  if (r.missing_products?.length) issues.push({ kind: "product_deleted", severity: "review", details: { ...about, lines: r.missing_products } });
  if (r.over_limit) issues.push({ kind: "credit_limit_passed", severity: "review", details: { ...about, debt: r.debt ?? 0, balance_after: r.balance_after ?? null, credit_limit: r.credit_limit ?? null } });
  if (r.customer_missing) issues.push({ kind: "customer_missing", severity: "review", details: { ...about, debt: r.debt ?? 0 } });
  if (r.renumbered) issues.push({ kind: "receipt_renumbered", severity: "info", details: about });
  const ageH = (ctx.serverNow.getTime() - Date.parse(ctx.occurredAt)) / 3_600_000;
  if (ageH > ctx.blockHours) issues.push({ kind: "late_offline", severity: "review", details: { ...about, hours_late: Math.round(ageH) } });

  return { status: issues.some((i) => i.severity === "review") ? "review" : "applied", result, issues };
}
```

- [ ] **Step 4: Run, expect pass** — `npx tsx --test src/lib/pos-sync-sales.test.ts` → 6 tests pass.

- [ ] **Step 5: The handler** — `src/lib/pos-sync-handlers.ts`, add the imports and the entry:

```ts
import { env } from "../config/env";
import { notifyLowStock } from "./low-stock";
import { parseDueDateInput, parsePosDbError } from "./pos-sales";
import { offlineLimits } from "./pos-sync";
import { saleCreatePayload, saleOutcome, type OfflineSaleResult } from "./pos-sync-sales";
import { supabaseAdmin } from "./supabase";
```

```ts
  /**
   * A sale the till already made. Never refused for a business reason (pos_complete_sale_offline);
   * refused only when malformed or made by a role that may not sell. Safe to repeat: the sale id is the key.
   */
  "sale.create": async (ctx, payload) => {
    if (ctx.staffRole === "repair") {
      return { status: "rejected", code: "pos_role_denied", error: "Repair staff cannot record sales." };
    }
    const parsed = saleCreatePayload.safeParse(payload);
    if (!parsed.success) {
      return { status: "rejected", code: "invalid_payload", error: parsed.error.issues[0]?.message ?? "Invalid sale." };
    }
    const p = parsed.data;
    // A due date in the past is fine here: it was in the future when the sale was made.
    const due = p.payment_type === "credit" && p.due_date ? parseDueDateInput(p.due_date) : null;

    const { data, error } = await supabaseAdmin.rpc("pos_complete_sale_offline", {
      p_store_id: ctx.storeId,
      p_staff_id: ctx.staffId,
      p_actor_user_id: ctx.actorUserId,
      p_device_id: ctx.deviceId,
      p_sale_id: p.sale_id,
      p_occurred_at: ctx.occurredAt,
      p_receipt_no: p.receipt_no,
      p_items: p.items,
      p_payment_type: p.payment_type,
      p_customer_id: p.payment_type === "credit" ? (p.customer_id ?? null) : null,
      p_amount_paid: p.amount_paid ?? null,
      p_discount: p.discount ?? 0,
      p_due_date: due ? due.toISOString() : null,
    });
    if (error || !data) {
      const known = parsePosDbError(error?.message);
      if (known) return { status: "rejected", code: known.code, error: known.message };
      throw new Error(error?.message ?? "pos_complete_sale_offline returned nothing");
    }
    const result = data as OfflineSaleResult;
    if (!result.duplicate) {
      // Same low-stock alert as the online till; it never throws.
      await notifyLowStock(ctx.storeId, (result.stock_before ?? []).map((s) => ({ productId: s.product_id, before: Number(s.before) })));
    }
    return saleOutcome(result, { occurredAt: ctx.occurredAt, serverNow: new Date(), blockHours: offlineLimits(env).block_h });
  },
```

- [ ] **Step 6: Typecheck, full tests, commit**

```bash
npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): sale.create handler with review flags"
```

---

## Task 5: Copy products, customers and packs to the till (SERVER, test first)

A store can have 5 000 products and the Vercel bridge caps a response at about 4.5 MB, so the pull becomes paged. Paging is by `id` (stable even while rows change).

**Files:**
- Create: `src/lib/pos-sellable-packs.ts`, `src/lib/pos-sync-pull.test.ts`
- Modify: `src/lib/pos-sync-pull.ts`, `src/routes/pos/sales/packs.ts`, `src/routes/pos/sync/index.ts`, `src/validators/pos-sync.ts`

- [ ] **Step 1: Failing tests** — `src/lib/pos-sync-pull.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PULL_PAGE, nextPage, tillProductRow } from "./pos-sync-pull";

describe("pos-sync-pull", () => {
  it("asks for another page only when this one is full", () => {
    const full = Array.from({ length: PULL_PAGE }, (_, i) => ({ id: `id-${i}` }));
    assert.equal(nextPage(full), `id-${PULL_PAGE - 1}`);
    assert.equal(nextPage(full.slice(1)), null);
    assert.equal(nextPage([]), null);
  });

  it("gives the till a product without any cost field", () => {
    const row = tillProductRow({
      id: "p1", title: "Milk", image: "", photos: ["a.jpg"], category: "Dairy", barcode: "111", price: 120, pos_price: 110,
      cost_price: 80, stock: "8.000", min_stock: 2, sale_unit: "EACH", updated_at: "2026-12-06T10:00:00Z",
      barcodes: [{ code: "222", created_at: "2026-01-02" }, { code: "111", created_at: "2026-01-01" }],
    });
    assert.deepEqual(row, {
      id: "p1", title: "Milk", image: "a.jpg", category: "Dairy", barcodes: ["111", "222"], price: 110,
      stock: 8, min_stock: 2, sale_unit: "each", updated_at: "2026-12-06T10:00:00Z",
    });
    assert.equal("cost_price" in row, false);
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx tsx --test src/lib/pos-sync-pull.test.ts`.

- [ ] **Step 3: Packs helper** — `src/lib/pos-sellable-packs.ts`: move the body of the `GET /pos/sales/packs` handler (from `const packs = await loadVisiblePacks(storeId);` to the mapped array) into

```ts
// The packs a till can sell (GET /pos/sales/packs and the offline pull): active packs priced like online,
// with how many the current stock can cover.
import { maxSellablePacks } from "./pos-sales";
import { loadVisiblePacks } from "./store-packs";
import { supabaseAdmin } from "./supabase";

export async function sellablePacks(storeId: string) {
  const packs = await loadVisiblePacks(storeId);
  const ids = [...new Set(packs.flatMap((p) => p.items.map((i) => i.product_id)))];
  const stock = new Map<string, number>();
  if (ids.length) {
    const { data, error } = await supabaseAdmin.from("store_products").select("id, stock").eq("store_id", storeId).in("id", ids);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) stock.set(r.id as string, Number(r.stock ?? 0));
  }
  return packs.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    image: p.image,
    price: p.price,
    original_price: p.original_price,
    savings: p.savings,
    discount_percent: p.discount_percent,
    item_count: p.item_count,
    max_sellable: maxSellablePacks(p.items, stock),
    items: p.items.map((i) => ({
      product_id: i.product_id,
      name: i.name,
      image: i.image,
      unit_price: i.unit_price,
      quantity: i.quantity,
      free_qty: i.free_qty,
      stock: stock.get(i.product_id) ?? 0,
    })),
  }));
}
```
and make the route's `try` body `return c.json({ packs: await sellablePacks(storeId) }, 200);` (remove its now-unused imports).

- [ ] **Step 4: Rewrite the pull registry** — replace `src/lib/pos-sync-pull.ts` with

```ts
// Blink POS offline sync — what a till copies locally. One entry per local table.
//  delta tables   rows changed since the cursor, paged by id, deletes from pos_tombstones
//  replace tables the whole (small) list every time; the till replaces its copy
// The till copy never holds cost fields: the local database is shared by everyone who uses the PC.
import { normalizeSaleUnit, productBarcodes, tillPrice } from "./pos-catalog";
import { sellablePacks } from "./pos-sellable-packs";
import type { PosStaffRole } from "./pos-auth";
import { supabaseAdmin } from "./supabase";

export const PULL_PAGE = 1000;

export interface PullCtx {
  storeId: string;
  since: string | null;
  staffRole: PosStaffRole | null;
  /** Keyset paging: only rows with id > after. */
  after: string | null;
}
export interface PullTable {
  name: string;
  tombstones?: string;
  replace?: boolean;
  load(ctx: PullCtx): Promise<Record<string, unknown>[]>;
}
export interface PulledTable {
  rows: Record<string, unknown>[];
  deleted: string[];
  /** Pass back as `after` (with `table`) to get the next page; null = done. */
  next: string | null;
  replace: boolean;
}

/** The id to continue from when a page came back full. */
export function nextPage(rows: { id?: unknown }[]): string | null {
  return rows.length === PULL_PAGE ? String(rows[rows.length - 1].id) : null;
}

/** A store_products row (with its pos_barcodes) as the till keeps it. */
export function tillProductRow(row: any) {
  const extra = [...(row.barcodes ?? [])].sort((a: any, b: any) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? ""))).map((b: any) => b.code);
  return {
    id: row.id as string,
    title: row.title as string,
    image: ((row.photos ?? [])[0] ?? row.image ?? "") as string,
    category: (row.category ?? "") as string,
    barcodes: productBarcodes(row.barcode, extra),
    price: tillPrice(row.pos_price, row.price),
    stock: Number(row.stock ?? 0),
    min_stock: Number(row.min_stock ?? 0),
    sale_unit: normalizeSaleUnit(row.sale_unit) ?? "each",
    updated_at: row.updated_at as string,
  };
}

const PRODUCT_COLS = "id, title, image, photos, category, barcode, price, pos_price, stock, min_stock, sale_unit, updated_at, barcodes:pos_barcodes(code, created_at)";

export const PULL_TABLES: PullTable[] = [
  {
    name: "staff",
    tombstones: "pos_staff",
    async load({ storeId, since, after }) {
      let q = supabaseAdmin.from("pos_staff").select("id, name, role, is_active, updated_at").eq("store_id", storeId);
      if (since) q = q.gte("updated_at", since);
      if (after) q = q.gt("id", after);
      const { data, error } = await q.order("id").limit(PULL_PAGE);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  },
  {
    name: "settings",
    replace: true,
    async load({ storeId }) {
      const { data, error } = await supabaseAdmin.from("stores").select("id, name, logo, phone, pos_settings").eq("id", storeId).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? [data] : [];
    },
  },
  {
    name: "products",
    tombstones: "store_products",
    async load({ storeId, since, after }) {
      let q = supabaseAdmin.from("store_products").select(PRODUCT_COLS).eq("store_id", storeId);
      if (since) {
        // A new barcode does not touch the product row: also take products whose barcodes changed.
        const { data: touched, error: bErr } = await supabaseAdmin.from("pos_barcodes").select("product_id").eq("store_id", storeId).gte("updated_at", since).limit(PULL_PAGE);
        if (bErr) throw new Error(bErr.message);
        const ids = [...new Set((touched ?? []).map((b) => b.product_id as string))];
        q = ids.length ? q.or(`updated_at.gte.${since},id.in.(${ids.join(",")})`) : q.gte("updated_at", since);
      }
      if (after) q = q.gt("id", after);
      const { data, error } = await q.order("id").limit(PULL_PAGE);
      if (error) throw new Error(error.message);
      return (data ?? []).map(tillProductRow);
    },
  },
  {
    name: "customers",
    tombstones: "pos_customers",
    async load({ storeId, since, after }) {
      let q = supabaseAdmin.from("pos_customers").select("id, name, phone, balance, credit_limit, updated_at").eq("store_id", storeId);
      if (since) q = q.gte("updated_at", since);
      if (after) q = q.gt("id", after);
      const { data, error } = await q.order("id").limit(PULL_PAGE);
      if (error) throw new Error(error.message);
      return (data ?? []).map((c) => ({ ...c, balance: Number(c.balance ?? 0), credit_limit: c.credit_limit == null ? null : Number(c.credit_limit) }));
    },
  },
  {
    name: "packs",
    replace: true,
    async load({ storeId, staffRole }) {
      return staffRole === "repair" ? [] : sellablePacks(storeId);
    },
  },
];

/**
 * One pull. Without `page`: the first page of every table + deletes. With `page`: the next page of one
 * delta table (the till asks while a table's `next` is not null).
 */
export async function pullChanges(ctx: Omit<PullCtx, "after">, page?: { table: string; after: string }): Promise<Record<string, PulledTable>> {
  const tables = page ? PULL_TABLES.filter((t) => t.name === page.table && !t.replace) : PULL_TABLES;
  const tracked = page ? [] : tables.filter((t) => t.tombstones).map((t) => t.tombstones as string);
  const [rows, tombs] = await Promise.all([
    Promise.all(tables.map((t) => t.load({ ...ctx, after: page?.after ?? null }))),
    ctx.since && tracked.length
      ? supabaseAdmin.from("pos_tombstones").select("table_name, row_id").eq("store_id", ctx.storeId).in("table_name", tracked).gte("deleted_at", ctx.since).limit(5000)
      : Promise.resolve({ data: [] as { table_name: string; row_id: string }[], error: null }),
  ]);
  if (tombs.error) throw new Error(tombs.error.message);
  const out: Record<string, PulledTable> = {};
  tables.forEach((t, i) => {
    out[t.name] = {
      rows: rows[i],
      deleted: (tombs.data ?? []).filter((d) => d.table_name === t.tombstones).map((d) => d.row_id),
      next: t.replace ? null : nextPage(rows[i]),
      replace: !!t.replace,
    };
  });
  return out;
}
```
If `productBarcodes`, `tillPrice` or `normalizeSaleUnit` are not exported from `src/lib/pos-catalog.ts`, export them (they are defined there; `toPosProduct` uses all three).

- [ ] **Step 5: Route and validator** — `src/validators/pos-sync.ts`:

```ts
export const posSyncPullQuery = z.object({
  cursor: iso.optional(),
  table: z.string().regex(/^[a-z_]{1,40}$/).optional().openapi({ description: "With `after`: the next page of this table only" }),
  after: z.string().uuid().optional(),
});
```
and in `PosSyncPullResponse` the table shape becomes `z.object({ rows: z.array(z.record(z.string(), z.unknown())), deleted: z.array(z.string().uuid()), next: z.string().nullable(), replace: z.boolean() })`.

`src/routes/pos/sync/index.ts`, pull handler:
```ts
    const { cursor, table, after } = c.req.valid("query");
    const started = new Date();
    try {
      const tables = await pullChanges({ storeId, since: cursor ?? null, staffRole: staff?.role ?? null }, table && after ? { table, after } : undefined);
```

- [ ] **Step 6: Run, typecheck, openapi, commit**

```bash
npx tsx --test src/lib/pos-sync-pull.test.ts && npm run typecheck && npm test && npm run openapi
git add -A && git commit -m "feat(pos-sync): paged pull; products, customers and packs copied to the till"
```

**Hand-off to the user after Task 5:** apply `20261207120000_pos_offline_sales.sql` to the cloud database and deploy (or run locally) the server before Task 14.

---

## Task 6: Local tables v2 and mappers (POS, test first)

**Files:**
- Modify: `src/lib/offline/types.ts`, `src/lib/offline/db.ts`
- Create: `src/lib/offline/till-data.ts`, `src/lib/offline/__tests__/till-data.test.ts`

- [ ] **Step 1: Types** — append to `src/lib/offline/types.ts`; in `OutboxOp` add `staffId: string | null;`; in `WireOp` add `staff_id: string | null;`; in `PullResponse` the table shape becomes `{ rows: Record<string, unknown>[]; deleted: string[]; next: string | null; replace: boolean }`.

```ts
import type { ApiSellablePack, Sale } from "@/lib/blink/types/sales";

/** A product as the till keeps it: what selling needs, no cost fields. */
export interface LocalProduct {
  id: string;
  title: string;
  image: string;
  category: string;
  barcodes: string[];
  /** Till price. */
  price: number;
  stock: number;
  min_stock: number;
  sale_unit: string;
  updated_at: string;
}
export interface LocalCustomer {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  credit_limit: number | null;
  updated_at: string;
}
export type LocalPack = ApiSellablePack;
/** A sale made on this till, as the receipt shows it. `id` is also its operation id in the outbox. */
export type LocalSale = Sale;
```
(put the `import type` line at the top of the file).

- [ ] **Step 2: Database v2** — `src/lib/offline/db.ts`: add the table fields and a second version (keep version 1 untouched):

```ts
  products!: Table<LocalProduct, string>;
  customers!: Table<LocalCustomer, string>;
  packs!: Table<LocalPack, string>;
  sales!: Table<LocalSale, string>;
```
```ts
    // Stage 1A: the till's copy of the catalog and customers, and the sales it made.
    this.version(2).stores({
      products: "id, *barcodes",
      customers: "id",
      packs: "id",
      sales: "id, saleDate",
    });
```
Meta keys comment: add `receiptSeq` (this till's receipt counter).

- [ ] **Step 3: Failing tests** — `src/lib/offline/__tests__/till-data.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { categoriesOf, localToCustomer, localToProduct } from "@/lib/offline/till-data";
import type { LocalProduct } from "@/lib/offline/types";

const milk: LocalProduct = { id: "p1", title: "Milk", image: "m.jpg", category: "Dairy", barcodes: ["111", "222"], price: 110, stock: 8, min_stock: 2, sale_unit: "each", updated_at: "2026-12-06T10:00:00Z" };

describe("till data", () => {
  it("turns a local product into the product the till components use", () => {
    const p = localToProduct(milk, "store-1");
    expect(p).toMatchObject({ id: "p1", name: "Milk", price: 110, stock: 8, unit: "EACH", categoryId: "Dairy", image: "m.jpg", userId: "store-1", costPrice: null });
    expect(p.barcodes.map((b) => b.code)).toEqual(["111", "222"]);
    expect(p.category).toEqual({ id: "Dairy", name: "Dairy", productCount: 0 });
  });
  it("keeps weighted units and falls back to EACH for an unknown one", () => {
    expect(localToProduct({ ...milk, sale_unit: "kg" }, "s").unit).toBe("KG");
    expect(localToProduct({ ...milk, sale_unit: "crate" }, "s").unit).toBe("EACH");
  });
  it("lists the categories found in the products, by name, with counts", () => {
    const cats = categoriesOf([milk, { ...milk, id: "p2", category: "Dairy" }, { ...milk, id: "p3", category: "Bakery" }, { ...milk, id: "p4", category: "" }]);
    expect(cats).toEqual([{ id: "Bakery", name: "Bakery", productCount: 1 }, { id: "Dairy", name: "Dairy", productCount: 2 }]);
  });
  it("turns a local customer into the customer the payment dialog uses", () => {
    const c = localToCustomer({ id: "c1", name: "Karim", phone: null, balance: 100, credit_limit: 0, updated_at: "2026-12-06T10:00:00Z" });
    expect(c).toMatchObject({ id: "c1", name: "Karim", balance: 100, creditLimit: 0 });
  });
});
```

- [ ] **Step 4: Run, expect failure** — `npx vitest run src/lib/offline/__tests__/till-data.test.ts`.

- [ ] **Step 5: Implement** — `src/lib/offline/till-data.ts`

```ts
import { toProduct, type ApiProduct, type Category, type ProductWithCategoryAndBarcodes } from "@/lib/blink/types/catalog";
import { toCustomer, type Customer } from "@/lib/blink/types/customers";
import type { LocalCustomer, LocalProduct } from "@/lib/offline/types";

/** Fields the till copy does not keep; the till screens never read them. */
const NOT_KEPT = {
  description: null,
  photos: [],
  brand: "",
  pos_price: null,
  cost_price: null,
  production_date: null,
  expiry_date: null,
  is_available: true,
  review_status: "approved",
  review_note: null,
  suggested_price: null,
  suggestion_status: null,
  library_product_id: null,
} as const;

/** Local product -> the view model `ProductGrid`, the cart and the barcode index already use. */
export function localToProduct(p: LocalProduct, storeId: string): ProductWithCategoryAndBarcodes {
  const api: ApiProduct = { ...NOT_KEPT, ...p, photos: [], online_price: p.price, created_at: p.updated_at };
  return toProduct(api, storeId);
}

/** The category picker's list: the category names present in the products. */
export function categoriesOf(products: LocalProduct[]): Category[] {
  const counts = new Map<string, number>();
  for (const p of products) if (p.category) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, productCount]) => ({ id: name, name, productCount }));
}

export function localToCustomer(c: LocalCustomer): Customer {
  return toCustomer({ ...c, email: null, address: null, last_reminded_at: null, blink_user_id: null, created_at: c.updated_at });
}
```

- [ ] **Step 6: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): local catalog, customers, packs and sales tables"
```
`npm run typecheck` will report the two places that build an `OutboxOp` / `WireOp` without the new fields (`outbox.ts`, `engine.ts`); they are fixed in Task 7. If you want a green typecheck for this commit, do Task 7 Step 3 first.

---

## Task 7: Queue and engine — staff, chosen ids, paged pull (POS, test first)

**Files:**
- Modify: `src/lib/offline/outbox.ts`, `engine.ts`, `transport.ts`, `src/app/sync-api/pull/route.ts`, and their tests

- [ ] **Step 1: Failing tests** — add to `src/lib/offline/__tests__/outbox.test.ts`:

```ts
  it("keeps the id and the staff member it is given", async () => {
    const op = await enqueue(db, { kind: "sale.create", payload: {}, opId: "11111111-1111-4111-8111-111111111111", staffId: "staff-a" });
    expect(op.opId).toBe("11111111-1111-4111-8111-111111111111");
    expect(op.staffId).toBe("staff-a");
    expect((await enqueue(db, { kind: "sync.ping", payload: 1 })).staffId).toBeNull();
  });
```
and to `src/lib/offline/__tests__/engine.test.ts` (in the engine `describe`; update the existing pull fixtures to the new table shape by adding `next: null, replace: false` to every table object):

```ts
  it("sends who made each operation", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1, staffId: "staff-a" });
    const t = transport();
    await new SyncEngine(db, t).syncOnce();
    expect(t.pushed[0].ops[0].staff_id).toBe("staff-a");
  });

  it("follows the pages of a big table and saves the cursor only at the end", async () => {
    const calls: [string | null, { table: string; after: string } | undefined][] = [];
    const t = transport({
      pull: async (cursor, page) => {
        calls.push([cursor, page]);
        const row = (id: string) => ({ id, title: id, image: "", category: "", barcodes: [], price: 1, stock: 1, min_stock: 0, sale_unit: "each", updated_at: "u" });
        if (!page) return { ...emptyPull, tables: { products: { rows: [row("a")], deleted: [], next: "a", replace: false } } };
        if (page.after === "a") return { ...emptyPull, cursor: "IGNORED", tables: { products: { rows: [row("b")], deleted: [], next: "b", replace: false } } };
        return { ...emptyPull, cursor: "IGNORED", tables: { products: { rows: [row("c")], deleted: [], next: null, replace: false } } };
      },
    });
    await new SyncEngine(db, t).syncOnce();
    expect((await db.products.toArray()).map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(calls).toEqual([[null, undefined], [null, { table: "products", after: "a" }], [null, { table: "products", after: "b" }]]);
    expect(await getMeta<string>(db, "cursor")).toBe(emptyPull.cursor);
  });

  it("replaces a small table wholesale", async () => {
    await db.packs.put({ id: "old" } as never);
    const t = transport({
      pull: async () => ({ ...emptyPull, tables: { packs: { rows: [{ id: "new" }], deleted: [], next: null, replace: true } } }),
    });
    await new SyncEngine(db, t).syncOnce();
    expect((await db.packs.toArray()).map((p) => p.id)).toEqual(["new"]);
  });
```
and to `transport.test.ts`:
```ts
  it("asks for one table's next page", async () => {
    let seen = "";
    const t = httpTransport((async (url: RequestInfo | URL) => {
      seen = String(url);
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch);
    await t.pull("2026-12-06T10:00:00.000Z", { table: "products", after: "abc" });
    expect(seen).toBe("/sync-api/pull?cursor=2026-12-06T10%3A00%3A00.000Z&table=products&after=abc");
  });
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline`.

- [ ] **Step 3: Implement**

`outbox.ts` — `EnqueueInput` gains
```ts
  /** Use this id for the operation (a sale uses its own id, so history can find its sync state). */
  opId?: string;
  /** Who is unlocked on the till right now (null = the owner). */
  staffId?: string | null;
```
and in `enqueue`: `opId: input.opId ?? crypto.randomUUID(),` and `staffId: input.staffId ?? null,`.

`transport.ts` — `pull(cursor: string | null, page?: { table: string; after: string }): Promise<PullResponse>;` implemented as
```ts
    pull: (cursor, page) => {
      const q = new URLSearchParams();
      if (cursor) q.set("cursor", cursor);
      if (page) {
        q.set("table", page.table);
        q.set("after", page.after);
      }
      const qs = q.toString();
      return call<PullResponse>(`/sync-api/pull${qs ? `?${qs}` : ""}`);
    },
```
(keep the existing timeout argument the review added).

`engine.ts` — `pullTables` returns `{ staff: db.staff, settings: db.settings, products: db.products, customers: db.customers, packs: db.packs }`; the push maps `staff_id: o.staffId ?? null`; replace the pull part of `round()` and `applyPull` with:

```ts
      this.set({ phase: "pulling" });
      const cursor = (await getMeta<string>(this.db, "cursor")) ?? null;
      const first = await this.transport.pull(cursor);
      await this.applyTables(first);
      // Big tables come in pages; the cursor is saved only when every page is in, so a pull
      // interrupted half-way starts again from the same point.
      for (const [name, table] of Object.entries(first.tables)) {
        let after = table.next;
        while (after) {
          const page = await this.transport.pull(cursor, { table: name, after });
          await this.applyTables(page);
          after = page.tables[name]?.next ?? null;
        }
      }
      await setMeta(this.db, "cursor", first.cursor);
```
```ts
  private async applyTables(res: PullResponse): Promise<void> {
    const tables = pullTables(this.db);
    await this.db.transaction("rw", this.db.tables, async () => {
      for (const [name, change] of Object.entries(res.tables)) {
        const table = tables[name];
        if (!table) continue;
        if (change.replace) await table.clear();
        if (change.rows.length) await table.bulkPut(change.rows);
        if (change.deleted.length) await table.bulkDelete(change.deleted);
      }
    });
  }
```

`src/app/sync-api/pull/route.ts`:
```ts
export async function GET(req: Request) {
  const from = new URL(req.url).searchParams;
  const q = new URLSearchParams();
  for (const key of ["cursor", "table", "after"]) {
    const v = from.get(key);
    if (v) q.set(key, v);
  }
  const qs = q.toString();
  return forwardSync(`/pos/sync/pull${qs ? `?${qs}` : ""}`);
}
```

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): operations carry staff and chosen ids; paged and replace pulls"
```

---

## Task 8: Build a sale on the till (POS, pure, test first)

**Files:**
- Create: `src/lib/offline/sale.ts`, `src/lib/offline/__tests__/sale.test.ts`

- [ ] **Step 1: Failing tests** — `src/lib/offline/__tests__/sale.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { buildSale, formatReceiptNo, type BuildSaleInput } from "@/lib/offline/sale";
import type { LocalPack } from "@/lib/offline/types";

const pack: LocalPack = {
  id: "90000000-0000-4000-8000-000000000001", name: "Breakfast", description: null, image: null, price: 300, original_price: 340, savings: 40,
  discount_percent: 12, item_count: 1, max_sellable: 5,
  items: [{ product_id: "p1", name: "Milk", image: null, unit_price: 120, quantity: 1, free_qty: 1, stock: 8 }],
};
const input = (over: Partial<BuildSaleInput> = {}): BuildSaleInput => ({
  saleId: "f0000000-0000-4000-8000-000000000001",
  receiptNo: "2-000481",
  now: new Date("2026-12-06T10:00:00.000Z"),
  storeId: "store-1",
  items: [
    { productId: "p1", name: "Milk", price: 110, quantity: 2, stock: 8, unit: "EACH" },
    { productId: "p2", name: "Rice", price: 249.99, quantity: 0.35, stock: 2.5, unit: "KG" },
  ],
  packs: new Map([[pack.id, pack]]),
  paymentType: "CASH",
  customer: null,
  cashier: { id: "staff-a", name: "Amine" },
  shop: { name: "Sinta", companyProfile: null },
  ...over,
});

describe("buildSale", () => {
  it("numbers receipts <till>-<six digits>", () => {
    expect(formatReceiptNo(2, 481)).toBe("2-000481");
    expect(formatReceiptNo(12, 1234567)).toBe("12-1234567");
  });

  it("totals like the server: each line rounded, then summed", () => {
    const { sale, payload } = buildSale(input());
    expect(sale.totalAmount).toBe(307.5); // 220 + round(249.99 * 0.35 = 87.4965) = 87.50
    expect(sale.amountPaid).toBe(307.5);
    expect(sale.receiptNo).toBe("2-000481");
    expect(sale.saleDate.toISOString()).toBe("2026-12-06T10:00:00.000Z");
    expect(sale.cashier).toEqual({ name: "Amine" });
    expect(payload).toMatchObject({ sale_id: input().saleId, receipt_no: "2-000481", payment_type: "cash" });
    expect(payload.items).toEqual([
      { product_id: "p1", quantity: 2, price: 110, title: "Milk" },
      { product_id: "p2", quantity: 0.35, price: 249.99, title: "Rice" },
    ]);
  });

  it("clamps the discount and records a credit sale's debt on the customer", () => {
    const customer = { id: "c1", name: "Karim", phone: null, balance: 100, creditLimit: 500 } as never;
    const r = buildSale(input({ paymentType: "CREDIT", customer, amountPaid: 50, discount: 7.5, dueDate: "2026-12-20" }));
    expect(r.sale.discount).toBe(7.5);
    expect(r.sale.amountPaid).toBe(50);
    expect(r.debt).toBe(250);
    expect(r.sale.customer).toEqual({ name: "Karim", phone: null });
    expect(r.sale.dueDate?.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(r.payload).toMatchObject({ payment_type: "credit", customer_id: "c1", amount_paid: 50, discount: 7.5, due_date: "2026-12-20" });
    expect(buildSale(input({ discount: 9999 })).sale.discount).toBe(307.5);
  });

  it("sends a pack with its contents and takes the contents from stock", () => {
    const r = buildSale(input({ items: [{ productId: `pack:${pack.id}`, packId: pack.id, name: "Breakfast", price: 300, quantity: 2, stock: 5, unit: "EACH", packItems: [{ name: "Milk", quantity: 1, freeQty: 1 }] }] }));
    expect(r.payload.items).toEqual([{ pack_id: pack.id, quantity: 2, price: 300, name: "Breakfast", items: [{ product_id: "p1", name: "Milk", quantity: 1, free_qty: 1 }] }]);
    expect(r.stockChanges).toEqual([{ productId: "p1", delta: -4 }]);
    expect(r.sale.items[0]).toMatchObject({ productId: null, packId: pack.id, quantity: 2, price: 300, product: { name: "Breakfast", unit: "PACK" } });
  });

  it("refuses a pack this till no longer has, and an empty cart", () => {
    expect(() => buildSale(input({ packs: new Map(), items: [{ productId: `pack:${pack.id}`, packId: pack.id, name: "Breakfast", price: 300, quantity: 1, stock: 5, unit: "EACH" }] }))).toThrow("pack_unavailable");
    expect(() => buildSale(input({ items: [] }))).toThrow("empty_cart");
    expect(() => buildSale(input({ paymentType: "CREDIT" }))).toThrow("customer_required");
  });

  it("lists what leaves the shelf and which lines go below zero", () => {
    const r = buildSale(input({ items: [{ productId: "p2", name: "Rice", price: 200, quantity: 3.25, stock: 2.5, unit: "KG" }] }));
    expect(r.stockChanges).toEqual([{ productId: "p2", delta: -3.25 }]);
    expect(r.soldPastZero).toEqual([{ title: "Rice", stockAfter: -0.75 }]);
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline/__tests__/sale.test.ts`.

- [ ] **Step 3: Implement** — `src/lib/offline/sale.ts`

```ts
import type { Customer } from "@/lib/blink/types/customers";
import type { Sale } from "@/lib/blink/types/sales";
import type { CompanyProfile } from "@/lib/blink/types/settings";
import { calculateCartTotals, clampDiscount, resolveAmountPaid, type PaymentType } from "@/lib/cart-math";
import type { LocalPack } from "@/lib/offline/types";
import { roundMoney } from "@/lib/money";
import type { CartItem } from "@/types";

/** "<till code>-<counter>", e.g. 2-000481. Printed on the receipt and never changed afterwards. */
export const formatReceiptNo = (tillCode: number, counter: number) => `${tillCode}-${String(counter).padStart(6, "0")}`;

type WireLine =
  | { product_id: string; quantity: number; price: number; title: string }
  | { pack_id: string; quantity: number; price: number; name: string; items: { product_id: string; name: string; quantity: number; free_qty: number }[] };

/** The `sale.create` operation payload (server: src/lib/pos-sync-sales.ts). */
export interface SaleCreatePayload {
  sale_id: string;
  receipt_no: string;
  items: WireLine[];
  payment_type: "cash" | "card" | "credit";
  customer_id?: string | null;
  amount_paid?: number;
  discount?: number;
  due_date?: string;
}

export interface BuildSaleInput {
  saleId: string;
  receiptNo: string;
  now: Date;
  storeId: string;
  items: CartItem[];
  /** The till's packs by id (pack contents are sent with the sale). */
  packs: ReadonlyMap<string, LocalPack>;
  paymentType: PaymentType;
  customer: Customer | null;
  /** Credit: the deposit. Cash/card: ignored (settled in full). */
  amountPaid?: number;
  discount?: number;
  /** YYYY-MM-DD, credit sales with an unpaid part. */
  dueDate?: string;
  cashier: { id: string | null; name: string | null };
  shop: { name: string | null; companyProfile: CompanyProfile | null };
}

export interface BuiltSale {
  payload: SaleCreatePayload;
  /** What the receipt and the local history show. */
  sale: Sale;
  debt: number;
  /** Units leaving the shelf, per product (packs opened into their contents). */
  stockChanges: { productId: string; delta: number }[];
  soldPastZero: { title: string; stockAfter: number }[];
}

const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;

/**
 * Everything about a sale that can be decided on the till, with the same arithmetic as the server
 * (`cart-math.ts` mirrors `pos-sales.ts`). Throws `empty_cart`, `customer_required` or `pack_unavailable`.
 */
export function buildSale(input: BuildSaleInput): BuiltSale {
  if (input.items.length === 0) throw new Error("empty_cart");
  if (input.paymentType === "CREDIT" && !input.customer) throw new Error("customer_required");

  const totals = calculateCartTotals(input.items);
  const discount = clampDiscount(input.discount ?? 0, totals.totalAmount);
  const final = roundMoney(totals.totalAmount - discount);
  const payment = resolveAmountPaid(input.paymentType, input.amountPaid, final);

  const leaving = new Map<string, number>();
  const take = (productId: string, qty: number) => leaving.set(productId, round3((leaving.get(productId) ?? 0) + qty));
  const soldPastZero: BuiltSale["soldPastZero"] = [];

  const lines: WireLine[] = input.items.map((item) => {
    if (item.packId) {
      const pack = input.packs.get(item.packId);
      if (!pack) throw new Error("pack_unavailable");
      for (const c of pack.items) take(c.product_id, (c.quantity + c.free_qty) * item.quantity);
      return {
        pack_id: item.packId,
        quantity: item.quantity,
        price: item.price,
        name: item.name,
        items: pack.items.map((c) => ({ product_id: c.product_id, name: c.name, quantity: c.quantity, free_qty: c.free_qty })),
      };
    }
    take(item.productId, item.quantity);
    const after = round3(item.stock - item.quantity);
    if (after < 0) soldPastZero.push({ title: item.name, stockAfter: after });
    return { product_id: item.productId, quantity: item.quantity, price: item.price, title: item.name };
  });

  const credit = input.paymentType === "CREDIT";
  const dueDate = credit && payment.debt > 0 && input.dueDate ? input.dueDate : undefined;

  const sale: Sale = {
    id: input.saleId,
    receiptNo: input.receiptNo,
    userId: input.storeId,
    cashierId: input.cashier.id,
    totalAmount: totals.totalAmount,
    discount,
    paymentType: input.paymentType,
    saleDate: input.now,
    customerId: credit ? (input.customer?.id ?? null) : null,
    amountPaid: payment.amountPaid,
    dueDate: dueDate ? new Date(`${dueDate}T00:00:00.000Z`) : null,
    items: input.items.map((item, i) => ({
      id: `${input.saleId}:${i}`,
      saleId: input.saleId,
      productId: item.packId ? null : item.productId,
      quantity: item.quantity,
      price: item.price,
      discount: 0,
      unitCost: null,
      product: { name: item.name, unit: item.packId ? "PACK" : item.unit },
      packId: item.packId ?? null,
      packItems: item.packItems ?? null,
    })),
    user: { name: input.shop.name, companyProfile: input.shop.companyProfile },
    customer: credit && input.customer ? { name: input.customer.name, phone: input.customer.phone } : null,
    cashier: input.cashier.name ? { name: input.cashier.name } : null,
  };

  return {
    payload: {
      sale_id: input.saleId,
      receipt_no: input.receiptNo,
      items: lines,
      payment_type: input.paymentType.toLowerCase() as SaleCreatePayload["payment_type"],
      ...(credit ? { customer_id: input.customer?.id ?? null, amount_paid: payment.amountPaid } : {}),
      ...(discount > 0 ? { discount } : {}),
      ...(dueDate ? { due_date: dueDate } : {}),
    },
    sale,
    debt: payment.debt,
    stockChanges: [...leaving.entries()].map(([productId, qty]) => ({ productId, delta: -qty })),
    soldPastZero,
  };
}
```

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline/__tests__/sale.test.ts
git add -A && git commit -m "feat(offline): build a sale on the till (totals, receipt number, payload)"
```

---

## Task 9: Save and queue a sale in one step (POS, test first)

**Files:**
- Create: `src/lib/offline/record-sale.ts`, `src/lib/offline/__tests__/record-sale.test.ts`

- [ ] **Step 1: Failing tests** — `src/lib/offline/__tests__/record-sale.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, getMeta, setMeta } from "@/lib/offline/db";
import { pendingOps } from "@/lib/offline/outbox";
import { recordSale, type RecordSaleInput } from "@/lib/offline/record-sale";

let n = 0;
let db: PosLocalDb;
beforeEach(async () => {
  db = new PosLocalDb(`record-${++n}`);
  await setMeta(db, "device", { id: "d", code: 2, name: "Till 2", retired: false });
  await db.settings.put({ id: db.storeId, name: "Sinta", logo: null, phone: "0550", pos_settings: { invoice_footer: "Thanks" } });
  await db.products.put({ id: "p1", title: "Milk", image: "", category: "", barcodes: [], price: 110, stock: 8, min_stock: 0, sale_unit: "each", updated_at: "u" });
  await db.customers.put({ id: "c1", name: "Karim", phone: null, balance: 100, credit_limit: null, updated_at: "u" });
});

const input = (over: Partial<RecordSaleInput> = {}): RecordSaleInput => ({
  items: [{ productId: "p1", name: "Milk", price: 110, quantity: 2, stock: 8, unit: "EACH" }],
  paymentType: "CASH",
  customer: null,
  cashier: { id: null, name: "hamza" },
  now: new Date("2026-12-06T10:00:00.000Z"),
  ...over,
});

describe("recordSale", () => {
  it("saves the sale, queues it under the same id and numbers it from this till's counter", async () => {
    const a = await recordSale(db, input());
    const b = await recordSale(db, input());
    expect([a.sale.receiptNo, b.sale.receiptNo]).toEqual(["2-000001", "2-000002"]);
    expect(await getMeta<number>(db, "receiptSeq")).toBe(2);
    const ops = await pendingOps(db);
    expect(ops.map((o) => [o.kind, o.opId])).toEqual([["sale.create", a.sale.id], ["sale.create", b.sale.id]]);
    expect((await db.sales.get(a.sale.id))?.receiptNo).toBe("2-000001");
    expect(a.sale.user.companyProfile).toMatchObject({ name: "Sinta", phone: "0550", invoiceFooter: "Thanks" });
  });

  it("shows the effect at once: stock goes down, a credit customer owes more", async () => {
    const customer = { id: "c1", name: "Karim", phone: null, balance: 100, creditLimit: null } as never;
    await recordSale(db, input({ paymentType: "CREDIT", customer, amountPaid: 20 }));
    expect((await db.products.get("p1"))?.stock).toBe(6);
    expect((await db.customers.get("c1"))?.balance).toBe(300);
  });

  it("records who was at the till", async () => {
    await recordSale(db, input({ cashier: { id: "staff-a", name: "Amine" } }));
    expect((await pendingOps(db))[0].staffId).toBe("staff-a");
  });

  it("refuses when the till was never registered, and leaves nothing behind", async () => {
    await db.meta.delete("device");
    await expect(recordSale(db, input())).rejects.toThrow("till_not_registered");
    expect(await db.sales.count()).toBe(0);
    expect(await pendingOps(db)).toEqual([]);
    expect(await getMeta<number>(db, "receiptSeq")).toBeUndefined();
  });

  it("does not burn a receipt number when the sale cannot be built", async () => {
    await expect(recordSale(db, input({ items: [] }))).rejects.toThrow("empty_cart");
    expect(await getMeta<number>(db, "receiptSeq")).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run, expect failure** — `npx vitest run src/lib/offline/__tests__/record-sale.test.ts`.

- [ ] **Step 3: Implement** — `src/lib/offline/record-sale.ts`

```ts
import { toCompanyProfile } from "@/lib/blink/types/sales";
import { getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import { enqueue } from "@/lib/offline/outbox";
import { buildSale, formatReceiptNo, type BuildSaleInput, type BuiltSale } from "@/lib/offline/sale";
import type { SyncDevice } from "@/lib/offline/types";
import { roundMoney } from "@/lib/money";

export type RecordSaleInput = Pick<BuildSaleInput, "items" | "paymentType" | "customer" | "amountPaid" | "discount" | "dueDate" | "cashier"> & { now?: Date };

/**
 * Rings up a sale on this till: receipt number, local sale, stock and customer balance, and the queued
 * `sale.create` operation, all in ONE IndexedDB transaction. Either the sale exists and will be sent,
 * or nothing happened (and no receipt number was used).
 * Throws `till_not_registered` (the till has never synced), or what `buildSale` throws.
 */
export async function recordSale(db: PosLocalDb, input: RecordSaleInput): Promise<BuiltSale> {
  return db.transaction("rw", db.tables, async () => {
    const device = await getMeta<SyncDevice>(db, "device");
    if (!device) throw new Error("till_not_registered");

    const counter = ((await getMeta<number>(db, "receiptSeq")) ?? 0) + 1;
    const shop = await db.settings.get(db.storeId);
    const packs = new Map((await db.packs.toArray()).map((p) => [p.id, p]));
    const built = buildSale({
      ...input,
      saleId: crypto.randomUUID(),
      receiptNo: formatReceiptNo(device.code, counter),
      now: input.now ?? new Date(),
      storeId: db.storeId,
      packs,
      shop: {
        name: shop?.name ?? null,
        companyProfile: shop ? toCompanyProfile({ name: shop.name, logo: shop.logo, phone: shop.phone, pos_settings: shop.pos_settings }) : null,
      },
    });

    await setMeta(db, "receiptSeq", counter);
    await enqueue(
      db,
      { kind: "sale.create", payload: built.payload, opId: built.sale.id, staffId: input.cashier.id },
      () => built.sale.saleDate
    );
    await db.sales.put(built.sale);
    for (const change of built.stockChanges) {
      const p = await db.products.get(change.productId);
      if (p) await db.products.update(p.id, { stock: Math.round((p.stock + change.delta + Number.EPSILON) * 1000) / 1000 });
    }
    if (built.debt > 0 && built.sale.customerId) {
      const c = await db.customers.get(built.sale.customerId);
      if (c) await db.customers.update(c.id, { balance: roundMoney(c.balance + built.debt) });
    }
    return built;
  });
}
```
`enqueue` opens its own transaction; inside this one Dexie joins it to the parent, so everything commits or rolls back together.

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): record a sale locally and queue it in one transaction"
```

---

## Task 10: The till reads local data and sells locally (POS)

**Files:**
- Create: `src/hooks/use-till-data.ts`
- Modify: `src/app/pos/page.tsx`, `src/components/pos/pos-page-client.tsx`, `src/locales/{en,fr,ar}/pos.json`

- [ ] **Step 1: The hook** — `src/hooks/use-till-data.ts`

```ts
"use client";

import { useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { toSellablePack } from "@/lib/blink/types/sales";
import { getMeta } from "@/lib/offline/db";
import { categoriesOf, localToCustomer, localToProduct } from "@/lib/offline/till-data";

/**
 * What the till sells from: this PC's copy of the store's products, packs and customers, live.
 * `ready` is false until the first sync has filled it (a till must connect once before it can sell).
 */
export function useTillData() {
  const { user } = useAuth();
  const { db } = useSync();
  const storeId = user?.storeId ?? "";

  const local = useLiveQuery(
    async () =>
      db
        ? {
            products: await db.products.toArray(),
            customers: await db.customers.toArray(),
            packs: await db.packs.toArray(),
            synced: !!(await getMeta<string>(db, "cursor")),
          }
        : undefined,
    [db]
  );

  return useMemo(() => {
    if (!local) return { ready: false, loading: true, products: [], categories: [], customers: [], packs: [] };
    return {
      ready: local.synced,
      loading: false,
      products: local.products.map((p) => localToProduct(p, storeId)).sort((a, b) => a.name.localeCompare(b.name)),
      categories: categoriesOf(local.products),
      customers: local.customers.map(localToCustomer).sort((a, b) => a.name.localeCompare(b.name)),
      packs: local.packs.map(toSellablePack),
    };
  }, [local, storeId]);
}
```

- [ ] **Step 2: Thin page** — replace `src/app/pos/page.tsx` with

```tsx
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { PosPageClient } from "@/components/pos/pos-page-client";
import { getSession } from "@/lib/auth";

/**
 * Thin page: no shop data is rendered on the server. The till reads this PC's local copy
 * (`useTillData`), so the same page shell works with or without internet and can be cached.
 */
export default async function PosPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <PosPageClient />
      </MainLayout>
    </AuthGuard>
  );
}
```

- [ ] **Step 3: The till component** — `src/components/pos/pos-page-client.tsx`. Make exactly these changes.

(a) Imports: remove `import { completeSale } from '@/app/pos/actions';`, `import type { Customer } from "@/lib/blink/types/customers";` and the `Category` type import if now unused; add

```tsx
import { useSync } from '@/context/sync-context';
import { useTillData } from '@/hooks/use-till-data';
import { recordSale } from '@/lib/offline/record-sale';
```

(b) Signature and data. Replace the line `export function PosPageClient({ initialProducts, categories, customers, packs = [] }: …) {` with

```tsx
export function PosPageClient() {
  const till = useTillData();
  const { db, state: syncState, syncNow } = useSync();
  const initialProducts: PosProduct[] = till.products;
  const { categories, customers, packs } = till;
```

(c) Barcode scan: a code this PC does not know is only looked up on the server when there is a connection. Replace the block from `setIsSearching(true);` to the end of its `finally { … }` with

```tsx
    if (syncState.connectivity !== 'online') {
      toast({ variant: "destructive", sound: "warning", title: t('pos.scanError'), description: t('pos.productNotFoundOffline') });
      focusBarcode();
      return;
    }

    setIsSearching(true);
    try {
      const response = await fetch(`/api/products/${encodeURIComponent(scanned)}`);
      if (!response.ok) {
        throw new Error(t('pos.productNotFound'));
      }
      acceptProduct(await response.json() as Product);
      // The product exists on the server but not here yet: fetch the changes now.
      syncNow();
    } catch {
      toast({
        variant: "destructive",
        sound: "warning",
        title: t('pos.scanError'),
        description: t('pos.productNotFound'),
      });
      focusBarcode();
    } finally {
      setIsSearching(false);
    }
```
and add `syncState.connectivity, syncNow` to that `useCallback`'s dependency array.

(d) Completing a sale. Replace the whole `try { … } catch { … } finally { … }` inside `handleCompleteSale` (from `setIsCompleting(true);` to the end of the function body) with

```tsx
    if (!db) {
      toast({ variant: "destructive", title: t('pos.saleFailedTitle'), description: t('pos.tillNotReady') });
      return;
    }

    setIsCompleting(true);
    try {
      // The sale is saved on this PC and queued in one step, then sent as soon as there is a
      // connection. It is recorded at the prices shown here; the server flags any that changed.
      const result = await recordSale(db, {
        items: cart.activeCart.items,
        paymentType,
        customer: customers.find((c) => c.id === customerId) ?? null,
        amountPaid,
        discount,
        dueDate,
        cashier: { id: user.staff?.id ?? null, name: user.name },
      });
      syncNow();

      setLastSale(result.sale);
      setShowReceipt(true);
      cart.clearCart();
      toast({
        sound: 'cash',
        title: t('pos.saleCompletedTitle'),
        description: `${t('pos.saleCompletedDescription')} #${result.sale.receiptNo}`,
      });
      // Sold past zero: one non-blocking toast per product (max 3).
      for (const w of result.soldPastZero.slice(0, 3)) {
        toast({ variant: "destructive", sound: 'warning', title: t('pos.soldPastZero', { title: w.title, stock: w.stockAfter }) });
      }
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      const known: Record<string, string> = {
        till_not_registered: t('pos.tillNotReady'),
        pack_unavailable: t('pos.packUnavailable'),
        empty_cart: t('pos.emptyCartDescription'),
        customer_required: t('pos.customerRequiredDescription'),
      };
      toast({ variant: "destructive", title: t('pos.saleFailedTitle'), description: known[code] ?? code });
    } finally {
      setIsCompleting(false);
    }
```
The `formatCurrency` import and `const { formatCurrency } = useCurrency();` are no longer used by this function; remove them if nothing else in the file uses them (the change is shown by the payment dialog itself).

(e) First-use and loading states. Directly **above** the line `if (showReceipt && lastSale) {`, add

```tsx
  if (till.loading) {
    return <div className="flex h-[calc(100vh-64px)] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }
  if (!till.ready) {
    return (
      <div className="flex h-[calc(100vh-64px)] flex-col items-center justify-center gap-3 p-6 text-center">
        <PackageSearch className="h-10 w-10 text-muted-foreground" aria-hidden />
        <h2 className="font-poppins text-lg font-semibold">{t('pos.firstSyncTitle')}</h2>
        <p className="max-w-sm text-sm text-muted-foreground">{t('pos.firstSyncBody')}</p>
        <Button onClick={syncNow}>{t('pos.firstSyncRetry')}</Button>
      </div>
    );
  }
```
React's rules of hooks: these returns must come after every hook call in the component. They are placed just before the existing early return for the receipt, which is already after all hooks.

- [ ] **Step 4: Texts** — add to `src/locales/en/pos.json`:

```json
    "pos.productNotFoundOffline": "This PC does not know that barcode, and there is no internet to look it up.",
    "pos.tillNotReady": "This till has not finished its first sync. Connect it to the internet once.",
    "pos.packUnavailable": "A pack in this cart is no longer sold. Remove it and try again.",
    "pos.firstSyncTitle": "Getting your products",
    "pos.firstSyncBody": "This till needs the internet once to copy your products and customers. After that it sells with or without a connection.",
    "pos.firstSyncRetry": "Try again"
```
`fr/pos.json`:
```json
    "pos.productNotFoundOffline": "Ce PC ne connaît pas ce code-barres, et il n'y a pas d'internet pour le chercher.",
    "pos.tillNotReady": "Cette caisse n'a pas terminé sa première synchronisation. Connectez-la une fois à internet.",
    "pos.packUnavailable": "Un pack de ce panier n'est plus vendu. Retirez-le et réessayez.",
    "pos.firstSyncTitle": "Récupération de vos produits",
    "pos.firstSyncBody": "Cette caisse a besoin d'internet une fois pour copier vos produits et vos clients. Ensuite, elle vend avec ou sans connexion.",
    "pos.firstSyncRetry": "Réessayer"
```
`ar/pos.json`:
```json
    "pos.productNotFoundOffline": "هذا الحاسوب لا يعرف هذا الباركود، ولا يوجد انترنيت للبحث عنه.",
    "pos.tillNotReady": "لم يُكمل هذا الصندوق مزامنته الأولى. صِله بالانترنيت مرة واحدة.",
    "pos.packUnavailable": "إحدى الباقات في هذه السلة لم تعد تُباع. احذفها وحاول مجدداً.",
    "pos.firstSyncTitle": "جارٍ جلب منتجاتك",
    "pos.firstSyncBody": "يحتاج هذا الصندوق إلى الانترنيت مرة واحدة لنسخ منتجاتك وزبائنك. بعدها يبيع مع الاتصال أو بدونه.",
    "pos.firstSyncRetry": "حاول مجدداً"
```

- [ ] **Step 5: Remove what is no longer used** — in `src/app/pos/actions.ts`, delete `completeSale`, `CompleteSaleSchema` and `CompleteSaleInput` if `grep -rn "completeSale\b\|CompleteSaleInput" src` finds no other user; keep `getSellablePacks` only if still imported somewhere (`grep -rn getSellablePacks src`). Delete imports that become unused.

- [ ] **Step 6: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(pos): the till reads this PC's copy and records sales through the queue"
```

---

## Task 11: A cached till cannot bypass the lock (POS, test first)

Offline, the middleware that sends a locked till to `/lock` does not run. This task adds a local flag checked on the client.

**Files:**
- Create: `src/lib/offline/local-lock.ts`, `src/lib/offline/__tests__/local-lock.test.ts`
- Modify: `src/app/lock/lock-screen.tsx`, `src/components/auth-guard.tsx`, `src/context/auth-context.tsx`

- [ ] **Step 1: Failing test** — `src/lib/offline/__tests__/local-lock.test.ts`

```ts
import { beforeEach, describe, expect, it } from "vitest";

import { isLocallyLocked, setLocallyLocked } from "@/lib/offline/local-lock";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

describe("local lock", () => {
  it("remembers that the till is on the PIN screen", () => {
    expect(isLocallyLocked()).toBe(false);
    setLocallyLocked(true);
    expect(isLocallyLocked()).toBe(true);
    setLocallyLocked(false);
    expect(isLocallyLocked()).toBe(false);
  });
  it("is not locked where there is no storage (server render)", () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    expect(isLocallyLocked()).toBe(false);
    expect(() => setLocallyLocked(true)).not.toThrow();
  });
});
```

- [ ] **Step 2: Run, expect failure; implement** — `src/lib/offline/local-lock.ts`

```ts
/**
 * "This till is on the PIN screen", remembered on the PC itself. The server (`pos_sessions.locked_at`)
 * and the `pos_lock` cookie enforce the lock online; this flag covers the case they cannot: a till
 * page served from the cache with no internet. Not a security boundary on its own.
 */
const KEY = "blink-pos:locked";

export function isLocallyLocked(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setLocallyLocked(locked: boolean): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (locked) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the server-side lock still applies online.
  }
}
```

- [ ] **Step 3: Set and clear it** — `src/app/lock/lock-screen.tsx`: import `setLocallyLocked`; add near the other effects

```tsx
  // The PIN screen is showing: remember it on this PC, so a cached till page cannot open offline.
  useEffect(() => {
    setLocallyLocked(true);
  }, []);
```
and in `submit`, directly before `router.replace("/pos");`, add `setLocallyLocked(false);`. (Add `useEffect` to the React import if it is not there.)

`src/context/auth-context.tsx`, in `logout`, before calling `logoutAction()`: `setLocallyLocked(false);` (import it).

- [ ] **Step 4: Check it** — `src/components/auth-guard.tsx`

```tsx
"use client";

import React from 'react';
import { useAuth } from '@/context/auth-context';
import { usePathname, useRouter } from 'next/navigation';
import { Icons } from '@/components/icons';
import { useTranslation } from '@/hooks/use-translation';
import { isLocallyLocked } from '@/lib/offline/local-lock';

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useTranslation();
  // Read after mount: the flag lives in localStorage, which the server render does not have.
  const [locked, setLocked] = React.useState(false);

  React.useEffect(() => {
    if (!loading && !user) {
      router.push('/login');
    }
  }, [user, loading, router]);

  React.useEffect(() => {
    const now = isLocallyLocked() && pathname !== '/lock';
    setLocked(now);
    if (now) router.replace('/lock');
  }, [pathname, router]);

  if (loading || !user || locked) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
           <Icons.logo className="h-32 w-32 animate-pulse text-primary"/>
           <p className="text-muted-foreground">{t('authGuard.securing')}</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
```
Offline, `/lock` is not cached, so a locked till shows the "needs internet" page: selling while locked and offline arrives with Stage 1C.

- [ ] **Step 5: Verify and commit**

```bash
npx vitest run src/lib/offline && npm run typecheck && npm run lint
git add -A && git commit -m "feat(offline): local lock flag so a cached till cannot bypass the PIN screen"
```

---

## Task 12: Cache the till's page shell (POS)

Only `/pos` is cached: it is the only thin page. Rules from the spike: key = path + kind of request; ignore the `_rsc` value.

**Files:**
- Modify: `src/app/sw.ts`, `src/context/auth-context.tsx`

- [ ] **Step 1: The rule** — in `src/app/sw.ts`, add `NetworkFirst` to the `serwist` import, and above `const serwist = new Serwist({`:

```ts
/**
 * Thin pages: their server-rendered HTML holds no shop data (they read the local database), so the
 * shell may be cached and served with no internet. ONLY add a path here once its page is thin.
 */
const THIN_PAGES = new Set(["/pos"]);

/** Document, RSC payload and RSC prefetch are different answers for the same path. */
const shellKind = (request: Request) =>
  request.headers.get("RSC") === "1" ? (request.headers.get("Next-Router-Prefetch") === "1" ? "?__prefetch" : "?__rsc") : "";

const shellStrategy = new NetworkFirst({
  cacheName: "page-shells",
  // A till on a dead Wi-Fi must not hang: after 4 s, use the cached shell.
  networkTimeoutSeconds: 4,
  plugins: [
    {
      cacheKeyWillBeUsed: async ({ request }) => {
        const url = new URL(request.url);
        return url.origin + url.pathname + shellKind(request);
      },
      // Never keep a redirect (sign-in, lock) or an error as the shell.
      cacheWillUpdate: async ({ response }) => (response.status === 200 && !response.redirected ? response : null),
    },
  ],
});
```
and as the **first** entry of `runtimeCaching`:
```ts
    { matcher: ({ url, sameOrigin, request }) => sameOrigin && request.method === "GET" && THIN_PAGES.has(url.pathname), handler: shellStrategy },
```
Check the plugin callback names against `node_modules/serwist` types (`SerwistPlugin`); they follow Workbox (`cacheKeyWillBeUsed`, `cacheWillUpdate`).

- [ ] **Step 2: Forget the shell on sign-out** — `src/context/auth-context.tsx`, in `logout`, before `logoutAction()`:

```ts
    // The cached till shell carries the signed-in user's name and role.
    if (typeof caches !== "undefined") await caches.delete("page-shells").catch(() => false);
```

- [ ] **Step 3: Verify and commit**

```bash
npm run typecheck && npm run lint && npm run build
git add -A && git commit -m "feat(offline): cache the till page shell (thin pages only)"
```

---

## Task 13: Review of both branches

One review pass over `git diff <stage-0-head>...HEAD` in both worktrees, same brief as the Stage 0 review, plus these questions:
1. Can a sale be recorded twice, lost, or recorded with a different total than the receipt shows? Compare `buildSale` (POS) with `pos_complete_sale_offline` line by line: rounding, discount clamp, credit deposit cap.
2. Can `recordSale` commit the sale without the queued operation, or the reverse?
3. Does the pull ever write cost fields to the till, for any role?
4. With the till locked, signed out, or on another store: can `/pos` open from the cache and sell?
5. `pos_complete_sale_offline`: any path that raises for a well-formed sale? Any path that moves stock or a balance and then fails?

Fix what it finds; re-run all tests.

---

## Task 14: End-to-end check, spec and wiki

**Needs:** the migration applied and the server running (ask the user; do not do it yourself).

- [ ] **Step 1: Checklist** (production build, Chrome, signed in; "offline" = stop both local servers, as in Stage 0)

| # | Do | See |
|---|---|---|
| 1 | Open `/pos` after the first sync | Products, categories, packs and customers as before this change. |
| 2 | Sell 2 items for cash | Receipt with a number `<till>-000001`, shop header and cashier name; pill returns to "Synced". |
| 3 | `select receipt_no, sold_offline, total_amount, sale_date from pos_sales order by created_at desc limit 1` (user runs it) | Same number, `sold_offline = true`, same total, same time. |
| 4 | Offline: scan a known barcode, sell by weight, sell a pack, sell on credit to a customer | Each gives a receipt; stock on the grid drops; the customer's balance in the payment dialog grows; pill "Offline · 4 waiting". |
| 5 | Offline: reload `/pos` | The till opens (cached shell) with the cart and products. |
| 6 | Offline: scan an unknown barcode | Toast "This PC does not know that barcode…". |
| 7 | Online again | All four sent; `pos_sales` has four more rows, once each. |
| 8 | Change a product's till price in another browser, sell it on the till within a minute | Sale recorded at the old price; `select kind from pos_sync_issues order by created_at desc limit 1` → `price_differs`. |
| 9 | Lock the till, then go offline and open `/pos` | Not the till: the "needs internet" page. |
| 10 | Sign in as a cashier (staff PIN), sell offline, switch to the owner, go online | `pos_sales.staff_id` is the cashier's for that sale. |
| 11 | Sales history (`/reports/history`) online | The offline sales are listed with their device numbers. |
| 12 | Arabic | New texts in Arabic; receipt prints right-to-left as before. |

- [ ] **Step 2: Spec** — in `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md` §5, replace the rows "Sale" and "Sale made while online" with one row: *Sale (online or offline) — always recorded from the till's queue, at the prices the till showed and the time it happened, with the till's own receipt number. Flagged for review when a price differs from the **current** catalog price, a product or the customer was deleted, the credit limit is passed, or the sale waited longer than 72 h.* In §6 "Receipt numbers", replace "Online receipts keep today's server numbers" with "Every till receipt uses the device number."

- [ ] **Step 3: Wiki** — update `entities/blink-pos.md` (what 1A added: function, handler, pull tables, thin `/pos`, the six decisions), and append to `log.md`.

---

## Self-review (done while writing)

- **Spec coverage (stage 1 row, part A):** till reads the local DB → Tasks 5–7, 10; offline sale, credit sale, packs → Tasks 2, 4, 8–10; receipt numbering and printing → Tasks 8–10 (the existing `Receipt` component prints the locally built `Sale`); server charged-price path → Tasks 2, 4; who made it → Task 3; page available offline → Tasks 10–12. Review list UI, history marks, cancel → plan 1B. Offline PIN → plan 1C.
- **Names checked:** `saleCreatePayload` / `SaleCreatePayload` fields match between `pos-sync-sales.ts` (server) and `sale.ts` (POS): `sale_id, receipt_no, items[{product_id, quantity, price, title} | {pack_id, quantity, price, name, items[{product_id, name, quantity, free_qty}]}], payment_type, customer_id, amount_paid, discount, due_date`. SQL parameter names match the `rpc` call. `PulledTable` (`rows, deleted, next, replace`) matches `PullResponse` on the POS. `recordSale(db, RecordSaleInput)` → `BuiltSale { payload, sale, debt, stockChanges, soldPastZero }` is what Task 10 reads. `enqueue(db, { kind, payload, opId?, staffId?, apply? }, now?)`.
- **Known limits, stated:** price check uses the current catalog price; pack `max_sellable` on the till is as of the last sync; a barcode removed from a product stays on the till until the product row changes; `/lock` does not open offline.
