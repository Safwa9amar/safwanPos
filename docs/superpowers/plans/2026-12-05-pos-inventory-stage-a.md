# POS Inventory Stage A Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every stock change is logged with a reason. Every arrival is a batch with its own buy price. Sales are costed from the batches they actually consume (expiry first, then oldest). The till can oversell with a warning. The POS shows buy, till and online price with margins.

**Architecture:**
- Two new tables: `pos_stock_batches` and `pos_stock_movements`.
- A row trigger on `store_products.stock` does the batch work and writes the history for **every** writer: SQL functions, PostgREST writes from the merchant app, and online orders.
- Writers pass the reason, reference, cost and expiry through transaction-local settings (`pos_stock_ctx(jsonb)`). A write without context is logged as `app_edit`, or `opening` on insert.
- An increase that carries the reference of an earlier decrease (e.g. a sale cancel) restores that decrease's exact batches.
- The existing SQL functions keep their names and signatures. They only gain context calls and the sale-costing step.

**Tech stack:**
- blink-server: Hono, @hono/zod-openapi, supabase-js, plpgsql migrations, node:test via tsx.
- safwanPos: Next.js 15, shadcn/ui, react-hook-form + zod, i18next (en/fr/ar, RTL), vitest.

**Spec:** `docs/superpowers/specs/2026-12-05-pos-inventory-stage-a-design.md`. This plan refines §3.5/§4: restores use the movement history, not a `batches` column on sale and order lines, and recording happens in a trigger.

**Repos / worktrees:**
- Server: `~/blink-server-wt/pos-signup`. Branch `feat/inventory-a` from `origin/main`. `node_modules` is a symlink.
- POS: `~/safwanPos-wt/pos-signup`. Branch `feat/inventory-a` (spec and plan are already committed there).
- **Disk is nearly full. Never run `next build` or `npm install`.** Verify with `npx tsc --noEmit -p .`, tests and lint.

**DB checks:** a runner applies a SQL file plus scenario SQL against the cloud DB **inside a transaction that always ROLLBACKs**. Script: `/private/tmp/claude-502/-Users-hamzasafwan-blink/98d92649-8c6b-430f-af82-e4de2c55c2ac/scratchpad/inv/run.cjs` (Task 3). The real apply happens only at deploy, in Task 14.

---

## File map

**blink-server**

| File | Responsibility |
|---|---|
| `supabase/migrations/20261205160000_pos_inventory_batches.sql` | Tables, columns, context helpers, trigger, `pos_stock_change`, `pos_sale_item_add_cost`, `pos_stock_batch_set_cost`, cost summary, backfill |
| `supabase/migrations/20261205160100_pos_inventory_callers.sql` | `CREATE OR REPLACE` of the existing functions with context calls and sale costing, plus `pos_stats` / `pos_zakat_figures` |
| `src/db/schema/pos.ts` | Drizzle mirror of the 2 tables and the new `pos_sale_items` columns |
| `src/lib/pos-inventory.ts` (+ `.test.ts`) | Pure helpers: margin, adjustment-reason lists, weighed-unit rule |
| `src/lib/low-stock.ts` | Weighed units alert only when `min_stock > 0` |
| `src/validators/pos-inventory.ts` | Zod schemas for the stock endpoints and new product fields |
| `src/routes/pos/catalog/stock.ts` | `GET /products/{id}/stock`, `POST /products/{id}/stock/adjust`, `PATCH /stock/batches/{id}` |
| `src/routes/pos/catalog/index.ts` | Mount `stock.ts` |
| `src/routes/pos/catalog/products-read.ts`, `shared.ts` | `avg_cost`, `margin_pct`, `owed`, `unknown_cost_qty`; `filter=no_cost\|negative` |
| `src/routes/pos/catalog/product-ops.ts` | PATCH ignores `stock` |
| `src/routes/pos/sales/complete.ts` | Pass `warnings`; drop `insufficient_stock` from the docs |
| `src/routes/orders/create.ts` | `pos_stock_change` RPC instead of `update({stock})` |
| `src/routes/pos/reports/*` stats route | Pass `uncosted_units`, `revenue_uncosted` |

**safwanPos**

| File | Responsibility |
|---|---|
| `src/lib/blink/types/inventory.ts` | API types for stock/batches/movements |
| `src/lib/inventory.ts` (+ test) | margin %, reason → i18n key map |
| `src/app/inventory/stock-actions.ts` | Server actions: `getProductStock`, `adjustStock`, `setBatchCost` |
| `src/components/inventory/price-margin.tsx` | "+X DA · Y%" badge |
| `src/components/inventory/product-form.tsx` | "Prices & stock" section |
| `src/components/inventory/adjust-stock-dialog.tsx` | Add/remove with reason |
| `src/components/inventory/product-stock-tab.tsx` | Batches + history tables |
| `src/components/inventory/*table*` / list page | Buy price and margin columns, filters, owed badge |
| till cart / checkout component | Warning toast from `warnings` |
| `src/components/purchases/direct-purchase-form.tsx` + PO receive dialog | New till price input (no ×1.2), expiry per line |
| stats / home profit card | "Profit incomplete" notice |
| `src/locales/{en,fr,ar}/inventory.json` (+ purchases/pos/stats) | Strings |

---

## Task 1: Migration — tables, context, trigger, helpers, backfill

**Files:** Create `~/blink-server-wt/pos-signup/supabase/migrations/20261205160000_pos_inventory_batches.sql`

- [ ] **Step 1: Branch**

```bash
cd ~/blink-server-wt/pos-signup && git fetch -q origin && git checkout -q -B feat/inventory-a origin/main
```

- [ ] **Step 2: Write the migration** (complete file)

```sql
-- Blink POS inventory stage A (spec safwanPos/docs/superpowers/specs/2026-12-05-pos-inventory-stage-a-design.md).
-- Every arrival is a batch with its own buy price; every stock change is a movement.
-- A row trigger on store_products.stock does the batch work for EVERY writer (POS SQL
-- functions, merchant app, online orders). Writers describe the change through
-- transaction-local settings: SELECT pos_stock_ctx('{"reason":"sale","ref_type":"sale",...}').
-- Without context a change is 'app_edit' (or 'opening' for a new product).

-- ─── Tables ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.pos_stock_batches (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES public.store_products(id) ON DELETE CASCADE,
  received_qty  numeric(12,3) NOT NULL CHECK (received_qty > 0),
  remaining_qty numeric(12,3) NOT NULL CHECK (remaining_qty >= 0),
  covered_qty   numeric(12,3) NOT NULL DEFAULT 0,   -- units that went to cover earlier oversold units
  unit_cost     numeric(12,2) CHECK (unit_cost IS NULL OR unit_cost > 0),  -- null = buy price unknown
  expiry_date   date,
  source        text NOT NULL CHECK (source IN ('opening','purchase_order','direct_purchase','adjustment','import','return','backfill')),
  source_id     uuid,
  supplier_id   uuid REFERENCES public.pos_suppliers(id) ON DELETE SET NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (remaining_qty <= received_qty)
);
CREATE INDEX IF NOT EXISTS idx_pos_stock_batches_open
  ON public.pos_stock_batches (product_id, expiry_date NULLS LAST, received_at, id) WHERE remaining_qty > 0;
CREATE INDEX IF NOT EXISTS idx_pos_stock_batches_store_expiry ON public.pos_stock_batches (store_id, expiry_date) WHERE remaining_qty > 0;
CREATE INDEX IF NOT EXISTS idx_pos_stock_batches_source ON public.pos_stock_batches (source, source_id);

CREATE TABLE IF NOT EXISTS public.pos_stock_movements (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id         uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  product_id       uuid REFERENCES public.store_products(id) ON DELETE SET NULL,
  product_title    text,
  qty_change       numeric(12,3) NOT NULL CHECK (qty_change <> 0),
  qty_before       numeric(12,3) NOT NULL,
  qty_after        numeric(12,3) NOT NULL,
  reason           text NOT NULL CHECK (reason IN (
                     'sale','sale_cancel','online_order','online_order_cancel',
                     'purchase_receive','direct_purchase','direct_purchase_reverse',
                     'repair_part','repair_part_return','adjustment_in','adjustment_out',
                     'import','opening','app_edit','backup_restore')),
  sub_reason       text CHECK (sub_reason IS NULL OR sub_reason IN (
                     'damaged','lost','expired','theft','own_use','found','customer_return','correction','opening')),
  ref_type         text,
  ref_id           uuid,
  batches          jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{batch_id, qty, unit_cost}] taken (out) or filled (in)
  uncosted_qty     numeric(12,3) NOT NULL DEFAULT 0,      -- out: units with no batch behind them (stock went negative)
  uncosted_open    numeric(12,3) NOT NULL DEFAULT 0,      -- of those, not yet covered by a later arrival
  covered_cost     numeric(14,2) NOT NULL DEFAULT 0,      -- cost of the later arrivals that covered them
  unknown_cost_qty numeric(12,3) NOT NULL DEFAULT 0,      -- units taken from batches whose buy price is unknown
  cost_total       numeric(14,2) NOT NULL DEFAULT 0,      -- Σ qty × unit_cost over batches with a known cost
  reversed_at      timestamptz,                           -- out reversed by a later in (cancel / return)
  note             text,
  staff_id         uuid REFERENCES public.pos_staff(id) ON DELETE SET NULL,
  actor_user_id    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_product ON public.pos_stock_movements (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_store ON public.pos_stock_movements (store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_ref ON public.pos_stock_movements (ref_type, ref_id);
CREATE INDEX IF NOT EXISTS idx_pos_stock_movements_open ON public.pos_stock_movements (product_id, created_at) WHERE uncosted_open > 0;

ALTER TABLE public.pos_stock_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_stock_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_stock_batches, public.pos_stock_movements FROM anon, authenticated;

-- Sale lines: which units had no known buy price. cost_known follows.
ALTER TABLE public.pos_sale_items
  ADD COLUMN IF NOT EXISTS uncosted_qty numeric(12,3) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unknown_cost_qty numeric(12,3) NOT NULL DEFAULT 0;
-- Old lines without a cost are unknown.
UPDATE public.pos_sale_items SET unknown_cost_qty = quantity WHERE unit_cost IS NULL AND unknown_cost_qty = 0;
ALTER TABLE public.pos_sale_items
  ADD COLUMN IF NOT EXISTS cost_known boolean GENERATED ALWAYS AS (uncosted_qty = 0 AND unknown_cost_qty = 0) STORED;

-- ─── Context (transaction-local settings) ────────────────────────────
CREATE OR REPLACE FUNCTION public.pos_stock_ctx(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE k text;
BEGIN
  FOREACH k IN ARRAY ARRAY['reason','sub_reason','ref_type','ref_id','unit_cost','expiry','source','source_id',
                           'supplier','staff','actor','note','take_source_id'] LOOP
    PERFORM set_config('blink.stock_' || k, coalesce(p->>k, ''), true);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.pos_stock_ctx_get(k text) RETURNS text
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT nullif(current_setting('blink.stock_' || k, true), '')
$$;

-- ─── Back-fill a sale line's cost once its units get one ─────────────
-- p_from 'uncosted' = units sold with no batch (covered by a later arrival);
-- 'unknown' = units from a batch whose buy price was set afterwards. Loose
-- product lines only (pack lines keep their snapshot).
CREATE OR REPLACE FUNCTION public.pos_sale_item_add_cost(
  p_sale uuid, p_product uuid, p_qty numeric, p_cost numeric, p_from text
) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE it record; q numeric; costed numeric;
BEGIN
  SELECT * INTO it FROM pos_sale_items
   WHERE sale_id = p_sale AND product_id = p_product AND pack_id IS NULL
     AND (CASE WHEN p_from = 'uncosted' THEN uncosted_qty ELSE unknown_cost_qty END) > 0
   ORDER BY id LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  q := least(p_qty, CASE WHEN p_from = 'uncosted' THEN it.uncosted_qty ELSE it.unknown_cost_qty END);
  costed := it.quantity - it.uncosted_qty - it.unknown_cost_qty;
  IF p_cost IS NULL THEN
    -- covered by an arrival of unknown cost: still unknown
    IF p_from = 'uncosted' THEN
      UPDATE pos_sale_items SET uncosted_qty = round(uncosted_qty - q, 3), unknown_cost_qty = round(unknown_cost_qty + q, 3)
       WHERE id = it.id;
    END IF;
    RETURN;
  END IF;
  UPDATE pos_sale_items SET
    uncosted_qty     = CASE WHEN p_from = 'uncosted' THEN round(uncosted_qty - q, 3) ELSE uncosted_qty END,
    unknown_cost_qty = CASE WHEN p_from = 'unknown'  THEN round(unknown_cost_qty - q, 3) ELSE unknown_cost_qty END,
    unit_cost        = round((coalesce(unit_cost, 0) * costed + p_cost * q) / nullif(costed + q, 0), 2)
   WHERE id = it.id;
END $$;

-- ─── The trigger: batches + movement for every stock change ──────────
CREATE OR REPLACE FUNCTION public.pos_stock_track() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_old      numeric := CASE WHEN TG_OP = 'INSERT' THEN 0 ELSE coalesce(OLD.stock, 0) END;
  v_new      numeric := coalesce(NEW.stock, 0);
  v_delta    numeric := round(v_new - v_old, 3);
  v_reason   text := coalesce(pos_stock_ctx_get('reason'), CASE WHEN TG_OP = 'INSERT' THEN 'opening' ELSE 'app_edit' END);
  v_ref_type text := pos_stock_ctx_get('ref_type');
  v_ref_id   uuid := pos_stock_ctx_get('ref_id')::uuid;
  v_cost     numeric := coalesce(nullif(pos_stock_ctx_get('unit_cost')::numeric, 0), nullif(NEW.cost_price, 0));
  v_expiry   date := coalesce(pos_stock_ctx_get('expiry')::date, CASE WHEN TG_OP = 'INSERT' THEN NEW.expiry_date END);
  v_source   text := coalesce(pos_stock_ctx_get('source'), CASE WHEN TG_OP = 'INSERT' THEN 'opening' ELSE 'adjustment' END);
  v_take_src uuid := pos_stock_ctx_get('take_source_id')::uuid;
  v_batches  jsonb := '[]'::jsonb;
  v_known_cost numeric := 0;
  v_unknown  numeric := 0;
  v_uncosted numeric := 0;
  v_left     numeric;
  v_need     numeric;
  v_take     numeric;
  v_owed     numeric;
  v_cover    numeric;
  v_c        numeric;
  v_covered  numeric;
  v_bid      uuid;
  v_mv       uuid;
  b record; m record; e jsonb;
BEGIN
  IF v_delta = 0 THEN RETURN NULL; END IF;

  IF v_delta > 0 THEN
    v_left := v_delta;
    -- 1. A reversal (sale cancel, part returned…): put the units back exactly where
    --    an earlier decrease with the same reference took them.
    IF v_ref_id IS NOT NULL THEN
      FOR m IN SELECT * FROM pos_stock_movements
                WHERE product_id = NEW.id AND ref_type = v_ref_type AND ref_id = v_ref_id
                  AND qty_change < 0 AND reversed_at IS NULL
                ORDER BY created_at FOR UPDATE LOOP
        EXIT WHEN v_left < -m.qty_change;
        FOR e IN SELECT * FROM jsonb_array_elements(m.batches) LOOP
          v_bid := NULL;
          UPDATE pos_stock_batches SET remaining_qty = round(remaining_qty + (e->>'qty')::numeric, 3)
           WHERE id = (e->>'batch_id')::uuid RETURNING id INTO v_bid;
          IF v_bid IS NULL THEN  -- the batch is gone: recreate it at the same cost
            INSERT INTO pos_stock_batches (store_id, product_id, received_qty, remaining_qty, unit_cost, source, source_id)
            VALUES (NEW.store_id, NEW.id, (e->>'qty')::numeric, (e->>'qty')::numeric, (e->>'unit_cost')::numeric, 'return', v_ref_id)
            RETURNING id INTO v_bid;
          END IF;
          v_batches := v_batches || jsonb_build_object('batch_id', v_bid, 'qty', (e->>'qty')::numeric, 'unit_cost', e->'unit_cost');
          IF e->>'unit_cost' IS NULL THEN v_unknown := v_unknown + (e->>'qty')::numeric;
          ELSE v_known_cost := v_known_cost + (e->>'qty')::numeric * (e->>'unit_cost')::numeric; END IF;
        END LOOP;
        -- Oversold units later covered by an arrival come back as a batch at that arrival's cost.
        v_covered := m.uncosted_qty - m.uncosted_open;
        IF v_covered > 0 THEN
          INSERT INTO pos_stock_batches (store_id, product_id, received_qty, remaining_qty, unit_cost, source, source_id)
          VALUES (NEW.store_id, NEW.id, v_covered, v_covered,
                  CASE WHEN m.covered_cost > 0 THEN round(m.covered_cost / v_covered, 2) END, 'return', v_ref_id)
          RETURNING id INTO v_bid;
          v_batches := v_batches || jsonb_build_object('batch_id', v_bid, 'qty', v_covered,
                         'unit_cost', CASE WHEN m.covered_cost > 0 THEN round(m.covered_cost / v_covered, 2) END);
          v_known_cost := v_known_cost + m.covered_cost;
        END IF;
        -- Still-open oversold units never had a batch: they just shrink what is owed.
        UPDATE pos_stock_movements SET reversed_at = now(), uncosted_open = 0 WHERE id = m.id;
        v_left := round(v_left - (-m.qty_change), 3);
      END LOOP;
    END IF;

    -- 2. Anything else is an arrival: cover oversold units first, the rest is a batch.
    IF v_left > 0 THEN
      v_owed  := greatest(-(v_old + (v_delta - v_left)), 0);
      v_cover := least(v_owed, v_left);
      v_c := v_cover;
      FOR m IN SELECT id, ref_type, ref_id, uncosted_open FROM pos_stock_movements
                WHERE product_id = NEW.id AND uncosted_open > 0 AND reversed_at IS NULL
                ORDER BY created_at, id FOR UPDATE LOOP
        EXIT WHEN v_c <= 0;
        v_take := least(m.uncosted_open, v_c);
        UPDATE pos_stock_movements SET uncosted_open = round(uncosted_open - v_take, 3),
               covered_cost = round(covered_cost + coalesce(v_cost, 0) * v_take, 2)
         WHERE id = m.id;
        IF m.ref_type = 'sale' THEN PERFORM pos_sale_item_add_cost(m.ref_id, NEW.id, v_take, v_cost, 'uncosted'); END IF;
        v_c := round(v_c - v_take, 3);
      END LOOP;
      INSERT INTO pos_stock_batches (store_id, product_id, received_qty, remaining_qty, covered_qty, unit_cost,
                                     expiry_date, source, source_id, supplier_id)
      VALUES (NEW.store_id, NEW.id, v_left, round(v_left - v_cover, 3), v_cover, round(v_cost, 2),
              v_expiry, v_source, pos_stock_ctx_get('source_id')::uuid, pos_stock_ctx_get('supplier')::uuid)
      RETURNING id INTO v_bid;
      v_batches := v_batches || jsonb_build_object('batch_id', v_bid, 'qty', v_left, 'unit_cost', round(v_cost, 2));
      IF v_cost IS NULL THEN v_unknown := v_unknown + v_left; ELSE v_known_cost := v_known_cost + v_left * v_cost; END IF;
    END IF;
  ELSE
    -- Out: a purchase reversal takes its own batches first; otherwise earliest expiry, then oldest.
    v_need := -v_delta;
    FOR b IN SELECT id, remaining_qty, unit_cost FROM pos_stock_batches
              WHERE product_id = NEW.id AND remaining_qty > 0
              ORDER BY CASE WHEN v_take_src IS NOT NULL AND source_id = v_take_src THEN 0 ELSE 1 END,
                       expiry_date NULLS LAST, received_at, id
              FOR UPDATE LOOP
      EXIT WHEN v_need <= 0;
      v_take := least(b.remaining_qty, v_need);
      UPDATE pos_stock_batches SET remaining_qty = round(remaining_qty - v_take, 3) WHERE id = b.id;
      v_batches := v_batches || jsonb_build_object('batch_id', b.id, 'qty', v_take, 'unit_cost', b.unit_cost);
      IF b.unit_cost IS NULL THEN v_unknown := v_unknown + v_take; ELSE v_known_cost := v_known_cost + v_take * b.unit_cost; END IF;
      v_need := round(v_need - v_take, 3);
    END LOOP;
    v_uncosted := greatest(v_need, 0);  -- sold past zero: nothing to take, costed later
  END IF;

  INSERT INTO pos_stock_movements (store_id, product_id, product_title, qty_change, qty_before, qty_after, reason, sub_reason,
                                   ref_type, ref_id, batches, uncosted_qty, uncosted_open, unknown_cost_qty, cost_total,
                                   note, staff_id, actor_user_id)
  VALUES (NEW.store_id, NEW.id, NEW.title, v_delta, v_old, v_new, v_reason, pos_stock_ctx_get('sub_reason'),
          v_ref_type, v_ref_id, v_batches, v_uncosted, v_uncosted, v_unknown, round(v_known_cost, 2),
          pos_stock_ctx_get('note'), pos_stock_ctx_get('staff')::uuid, pos_stock_ctx_get('actor')::uuid)
  RETURNING id INTO v_mv;
  PERFORM set_config('blink.stock_last_movement', v_mv::text, true);
  RETURN NULL;
END $$;

-- ─── One stock change from TypeScript (adjust, online order, opening) ─
-- Locks the product, applies the context, moves stock by p_delta, returns the movement.
CREATE OR REPLACE FUNCTION public.pos_stock_change(p_store uuid, p_product uuid, p_delta numeric, p_ctx jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE v_mv jsonb;
BEGIN
  IF p_delta IS NULL OR round(p_delta, 3) = 0 THEN RAISE EXCEPTION 'POS|invalid_quantity|Quantity must not be zero.'; END IF;
  PERFORM 1 FROM store_products WHERE id = p_product AND store_id = p_store FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'POS|product_not_found|Product not found.'; END IF;
  PERFORM pos_stock_ctx(coalesce(p_ctx, '{}'::jsonb));
  UPDATE store_products SET stock = round(stock + p_delta, 3) WHERE id = p_product;
  PERFORM pos_stock_ctx('{}'::jsonb);
  SELECT to_jsonb(m) INTO v_mv FROM pos_stock_movements m WHERE id = current_setting('blink.stock_last_movement')::uuid;
  RETURN v_mv;
END $$;

-- ─── Set the buy price of a batch whose price was unknown ────────────
-- Sales that already took units from it get that cost back-filled.
CREATE OR REPLACE FUNCTION public.pos_stock_batch_set_cost(p_store uuid, p_batch uuid, p_cost numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE b record; m record; e jsonb; q numeric;
BEGIN
  IF p_cost IS NULL OR p_cost <= 0 THEN RAISE EXCEPTION 'POS|invalid_cost|The buy price must be greater than zero.'; END IF;
  SELECT * INTO b FROM pos_stock_batches WHERE id = p_batch AND store_id = p_store FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'POS|not_found|Batch not found.'; END IF;
  IF b.unit_cost IS NOT NULL THEN RAISE EXCEPTION 'POS|cost_already_set|This batch already has a buy price.'; END IF;
  UPDATE pos_stock_batches SET unit_cost = round(p_cost, 2) WHERE id = b.id;
  FOR m IN SELECT * FROM pos_stock_movements
            WHERE product_id = b.product_id AND qty_change < 0 AND reversed_at IS NULL
              AND batches @> jsonb_build_array(jsonb_build_object('batch_id', b.id)) FOR UPDATE LOOP
    q := 0;
    FOR e IN SELECT * FROM jsonb_array_elements(m.batches) WHERE value->>'batch_id' = b.id::text LOOP
      q := q + (e->>'qty')::numeric;
    END LOOP;
    UPDATE pos_stock_movements SET
      unknown_cost_qty = greatest(round(unknown_cost_qty - q, 3), 0),
      cost_total = round(cost_total + q * p_cost, 2),
      batches = (SELECT jsonb_agg(CASE WHEN x->>'batch_id' = b.id::text THEN x || jsonb_build_object('unit_cost', round(p_cost, 2)) ELSE x END)
                   FROM jsonb_array_elements(m.batches) x)
     WHERE id = m.id;
    IF m.ref_type = 'sale' THEN PERFORM pos_sale_item_add_cost(m.ref_id, b.product_id, q, round(p_cost, 2), 'unknown'); END IF;
  END LOOP;
  RETURN jsonb_build_object('batch_id', b.id, 'unit_cost', round(p_cost, 2));
END $$;

-- ─── Cost summary per product (avg of what is on the shelf) ──────────
CREATE OR REPLACE FUNCTION public.pos_product_cost_summary(p_store uuid, p_ids uuid[])
RETURNS TABLE (product_id uuid, avg_cost numeric, value_at_cost numeric, known_qty numeric, unknown_qty numeric, next_expiry date)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT b.product_id,
         round(sum(b.remaining_qty * b.unit_cost) FILTER (WHERE b.unit_cost IS NOT NULL)
               / nullif(sum(b.remaining_qty) FILTER (WHERE b.unit_cost IS NOT NULL), 0), 2),
         round(coalesce(sum(b.remaining_qty * b.unit_cost) FILTER (WHERE b.unit_cost IS NOT NULL), 0), 2),
         coalesce(sum(b.remaining_qty) FILTER (WHERE b.unit_cost IS NOT NULL), 0),
         coalesce(sum(b.remaining_qty) FILTER (WHERE b.unit_cost IS NULL), 0),
         min(b.expiry_date)
    FROM pos_stock_batches b
   WHERE b.store_id = p_store AND b.remaining_qty > 0 AND (p_ids IS NULL OR b.product_id = ANY(p_ids))
   GROUP BY b.product_id
$$;

-- ─── Backfill: today's stock becomes one opening batch per product ───
INSERT INTO public.pos_stock_batches (store_id, product_id, received_qty, remaining_qty, unit_cost, expiry_date, source, received_at)
SELECT sp.store_id, sp.id, sp.stock, sp.stock, nullif(round(sp.cost_price, 2), 0), sp.expiry_date, 'backfill', now()
  FROM public.store_products sp
 WHERE sp.stock > 0
   AND NOT EXISTS (SELECT 1 FROM public.pos_stock_batches x WHERE x.product_id = sp.id);
INSERT INTO public.pos_stock_movements (store_id, product_id, product_title, qty_change, qty_before, qty_after, reason, sub_reason,
                                        batches, unknown_cost_qty, cost_total, note)
SELECT b.store_id, b.product_id, sp.title, b.received_qty, 0, b.received_qty, 'opening', 'opening',
       jsonb_build_array(jsonb_build_object('batch_id', b.id, 'qty', b.received_qty, 'unit_cost', b.unit_cost)),
       CASE WHEN b.unit_cost IS NULL THEN b.received_qty ELSE 0 END,
       coalesce(round(b.received_qty * b.unit_cost, 2), 0), 'Stock when stock history started'
  FROM public.pos_stock_batches b JOIN public.store_products sp ON sp.id = b.product_id
 WHERE b.source = 'backfill';

-- ─── Triggers (after the backfill so it is not double-counted) ───────
DROP TRIGGER IF EXISTS store_products_stock_track_ins ON public.store_products;
CREATE TRIGGER store_products_stock_track_ins AFTER INSERT ON public.store_products
  FOR EACH ROW WHEN (NEW.stock IS NOT NULL AND NEW.stock <> 0) EXECUTE FUNCTION public.pos_stock_track();
DROP TRIGGER IF EXISTS store_products_stock_track_upd ON public.store_products;
CREATE TRIGGER store_products_stock_track_upd AFTER UPDATE OF stock ON public.store_products
  FOR EACH ROW WHEN (NEW.stock IS DISTINCT FROM OLD.stock) EXECUTE FUNCTION public.pos_stock_track();

-- ─── Grants ──────────────────────────────────────────────────────────
REVOKE EXECUTE ON FUNCTION public.pos_stock_ctx(jsonb), public.pos_stock_ctx_get(text),
  public.pos_sale_item_add_cost(uuid, uuid, numeric, numeric, text), public.pos_stock_track(),
  public.pos_stock_change(uuid, uuid, numeric, jsonb), public.pos_stock_batch_set_cost(uuid, uuid, numeric),
  public.pos_product_cost_summary(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_stock_ctx(jsonb), public.pos_stock_ctx_get(text),
  public.pos_sale_item_add_cost(uuid, uuid, numeric, numeric, text),
  public.pos_stock_change(uuid, uuid, numeric, jsonb), public.pos_stock_batch_set_cost(uuid, uuid, numeric),
  public.pos_product_cost_summary(uuid, uuid[]) TO service_role;

NOTIFY pgrst, 'reload schema';
```

**Note:** the trigger function runs as the invoker, and only `service_role` (blink-server) writes `store_products`. The merchant app goes through blink-server, so the trigger always runs with the service role.

- [ ] **Step 3: Commit**

```bash
git add supabase/migrations/20261205160000_pos_inventory_batches.sql
git commit -m "feat(pos/inventory): stock batches + movements, tracking trigger, backfill"
```

---

## Task 2: Migration — existing functions use the context

**Files:** Create `supabase/migrations/20261205160100_pos_inventory_callers.sql`. Each function below is copied **in full** from its **latest** definition, then edited. Find the latest with `grep -ln "FUNCTION public.<name>(" supabase/migrations/*.sql | sort | tail -1`; case-insensitive for the lower-case files. Keep each function's REVOKE/GRANT lines.

- [ ] **Step 1: `pos_complete_sale`** (latest in `20261129130000_pos_sale_packs.sql`). Add declarations `v_costs jsonb; v_warnings jsonb;`. Then:
  1. **Delete** the "Stock guard on the COMBINED demand" `FOR r IN … RAISE EXCEPTION 'POS|insufficient_stock|…' … END LOOP;` block. The till may oversell.
  2. **Move** the `INSERT INTO public.pos_sales … RETURNING id, receipt_no INTO v_sale_id, v_receipt;` statement **above** the stock `UPDATE`.
  3. Wrap the stock `UPDATE` (unchanged otherwise):
     ```sql
     PERFORM pos_stock_ctx(jsonb_build_object('reason','sale','ref_type','sale','ref_id',v_sale_id,
                                              'staff',p_staff_id,'actor',p_actor_user_id));
     UPDATE public.store_products sp SET stock = round(sp.stock - (x->>'demand')::numeric, 3)
     FROM jsonb_array_elements(v_lines) x
     WHERE sp.id = (x->>'product_id')::uuid AND sp.store_id = p_store_id;
     PERFORM pos_stock_ctx('{}'::jsonb);

     -- What the batches said each product cost (expiry first, then oldest).
     SELECT coalesce(jsonb_object_agg(m.product_id::text, jsonb_build_object(
              'demand', -m.qty_change, 'known_qty', -m.qty_change - m.unknown_cost_qty - m.uncosted_qty,
              'known_cost', m.cost_total, 'unknown', m.unknown_cost_qty, 'uncosted', m.uncosted_qty,
              'avg', CASE WHEN (-m.qty_change - m.unknown_cost_qty - m.uncosted_qty) > 0
                          THEN round(m.cost_total / (-m.qty_change - m.unknown_cost_qty - m.uncosted_qty), 2) END,
              'after', m.qty_after, 'title', m.product_title)), '{}'::jsonb)
       INTO v_costs
       FROM public.pos_stock_movements m WHERE m.ref_type = 'sale' AND m.ref_id = v_sale_id;
     SELECT coalesce(jsonb_agg(jsonb_build_object('product_id', k, 'title', v->>'title', 'stock_after', (v->>'after')::numeric)), '[]'::jsonb)
       INTO v_warnings FROM jsonb_each(v_costs) AS t(k, v) WHERE (v->>'after')::numeric < 0;
     ```
  4. Replace the **loose** `INSERT INTO public.pos_sale_items …` with:
     ```sql
     INSERT INTO public.pos_sale_items (store_id, sale_id, product_id, product_title, quantity, price, discount,
                                        unit_cost, uncosted_qty, unknown_cost_qty)
     SELECT p_store_id, v_sale_id, (x->>'product_id')::uuid, x->>'title', (x->>'plain_qty')::numeric,
            (x->>'price')::numeric, 0, (c->>'avg')::numeric,
            round((c->>'uncosted')::numeric * (x->>'plain_qty')::numeric / nullif((c->>'demand')::numeric, 0), 3),
            round((c->>'unknown')::numeric  * (x->>'plain_qty')::numeric / nullif((c->>'demand')::numeric, 0), 3)
     FROM jsonb_array_elements(v_lines) x
     CROSS JOIN LATERAL (SELECT v_costs -> (x->>'product_id') AS c) cc
     WHERE (x->>'plain_qty')::numeric > 0;
     ```
  5. Replace the **pack** `INSERT` with (cost from the batches; the whole pack line is unknown if any component was):
     ```sql
     INSERT INTO public.pos_sale_items (store_id, sale_id, product_id, pack_id, product_title, quantity, price, discount,
                                        unit_cost, unknown_cost_qty, pack_items)
     SELECT p_store_id, v_sale_id, NULL, (x->>'pack_id')::uuid, x->>'name', (x->>'qty')::numeric,
            (x->>'price')::numeric, 0,
            (SELECT round(sum(((pi->>'quantity')::numeric + coalesce((pi->>'free_qty')::numeric, 0))
                              * coalesce((v_costs -> (pi->>'product_id') ->> 'avg')::numeric, 0)), 2)
               FROM jsonb_array_elements(x->'items') pi),
            CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(x->'items') pi
                               WHERE (v_costs -> (pi->>'product_id') ->> 'unknown')::numeric
                                   + (v_costs -> (pi->>'product_id') ->> 'uncosted')::numeric > 0)
                 THEN (x->>'qty')::numeric ELSE 0 END,
            (SELECT jsonb_agg(pi || jsonb_build_object('unit_cost', coalesce((v_costs -> (pi->>'product_id') ->> 'avg')::numeric, 0)))
               FROM jsonb_array_elements(x->'items') pi)
     FROM jsonb_array_elements(v_pack_lines) x;
     ```
  6. Add `'warnings', v_warnings` to the final `RETURN jsonb_build_object(…)`.

- [ ] **Step 2: `pos_cancel_sale`** (latest in `20261130150000_pos_sale_cancel.sql`). Around its existing stock `UPDATE … FROM (…) i WHERE …;` add:
  ```sql
  PERFORM pos_stock_ctx(jsonb_build_object('reason','sale_cancel','ref_type','sale','ref_id',s.id,
                                           'staff',p_staff_id,'note',p_reason));
  -- (existing UPDATE unchanged)
  PERFORM pos_stock_ctx('{}'::jsonb);
  ```
  The trigger reverses the sale's own movements: same batches, same cost. Old sales without movements become a `return` batch at `cost_price`.

- [ ] **Step 3: `pos_delete_sale`** (latest in `20261129130000_pos_sale_packs.sql`): add the same wrapper with `'reason','sale_cancel','note','deleted'` and no staff.

- [ ] **Step 4: `pos_purchase_order_receive`** (in `20261129121040_pos_suppliers.sql`, around line 264). Before the per-line `update public.store_products set stock = stock + v_line.qty, cost_price = v_item.cost_price …` add:
  ```sql
  perform pos_stock_ctx(jsonb_build_object('reason','purchase_receive','ref_type','purchase_order','ref_id',v_po.id,
            'unit_cost',v_item.cost_price,'source','purchase_order','source_id',v_po.id,'supplier',v_po.supplier_id,
            'expiry', v_line.expiry_date, 'staff', p_staff, 'actor', p_actor));
  ```
  After the update: `perform pos_stock_ctx('{}'::jsonb);`
  - Use the function's real names for the PO record, the line and the staff/actor params. If it has no staff/actor params, omit those keys.
  - `v_line` is built from the received-lines jsonb. Add `expiry_date date` to its record/`jsonb_to_recordset` column list so each received line may carry `"expiry_date": "YYYY-MM-DD"`.
  - `cost_price = v_item.cost_price` stays: it is the last purchase price.

- [ ] **Step 5: `pos_direct_purchase_create`** (same file, around line 317).
  1. Before the per-line product update add:
     ```sql
     perform pos_stock_ctx(jsonb_build_object('reason','direct_purchase','ref_type','direct_purchase','ref_id',v_id,
               'unit_cost',v_cost,'source','direct_purchase','source_id',v_id,'expiry',v_it->>'expiry_date'));
     ```
     `v_id` is the function's new purchase id variable. Add `perform pos_stock_ctx('{}'::jsonb);` after it.
  2. Replace the `pos_price = case when coalesce((v_it->>'update_product')::boolean, false) then round(v_cost * 1.2, 2) else pos_price end` line with:
     ```sql
     pos_price = case when (v_it->>'new_pos_price') is not null and (v_it->>'new_pos_price')::numeric > 0
                      then round((v_it->>'new_pos_price')::numeric, 2) else pos_price end
     ```

- [ ] **Step 6: `pos_direct_purchase_delete`** (same file, around line 349). Before the reversal loop add:
  ```sql
  if exists (select 1 from pos_stock_batches
              where source = 'direct_purchase' and source_id = p_id and remaining_qty < received_qty - covered_qty) then
    raise exception 'code:batch_already_used:Some of this purchase was already sold or used. Adjust the stock instead.';
  end if;
  perform pos_stock_ctx(jsonb_build_object('reason','direct_purchase_reverse','ref_type','direct_purchase','ref_id',p_id,
            'take_source_id',p_id));
  ```
  Use the function's real purchase-id parameter name. Add `perform pos_stock_ctx('{}'::jsonb);` after the loop. Keep the existing `stock_too_low` check.

- [ ] **Step 7: Repairs** (`20261129121050_pos_repairs.sql`).
  - **`pos_repair_add_part`** (inventory branch):
    1. Keep the `no_stock` check.
    2. Move `insert into pos_repair_parts … returning id into part_id;` **before** the stock update.
    3. Wrap the update:
       ```sql
       perform pos_stock_ctx(jsonb_build_object('reason','repair_part','ref_type','repair_part','ref_id',part_id));
       update store_products set stock = stock - p_quantity where id = prod.id;
       perform pos_stock_ctx('{}'::jsonb);
       -- Cost from the batches actually used; else the old fallback.
       update pos_repair_parts set unit_cost = round(coalesce(
           (select case when (-qty_change - unknown_cost_qty - uncosted_qty) > 0
                        then cost_total / (-qty_change - unknown_cost_qty - uncosted_qty) end
              from pos_stock_movements where id = current_setting('blink.stock_last_movement')::uuid),
           cost, prod.cost_price, 0), 2)
        where id = part_id;
       ```
    4. Build the insert with `unit_cost` = `round(coalesce(cost, prod.cost_price, 0), 2)` as today; it is overwritten above.
  - **`pos_repair_remove_part`**: wrap the restock update with `perform pos_stock_ctx(jsonb_build_object('reason','repair_part_return','ref_type','repair_part','ref_id',part.id));` and clear it after.
  - **`pos_repair_delete`**: replace the set-based restock with a per-part loop so each part reverses its own movement:
    ```sql
    for p in select id, product_id, quantity from pos_repair_parts where job_id = j.id and product_id is not null loop
      perform pos_stock_ctx(jsonb_build_object('reason','repair_part_return','ref_type','repair_part','ref_id',p.id));
      update store_products set stock = stock + p.quantity where id = p.product_id and store_id = p_store;
    end loop;
    perform pos_stock_ctx('{}'::jsonb);
    ```
    Declare `p record;`.

- [ ] **Step 8: `pos_add_stock`** (`20261129121010_pos_catalog.sql`): before its `UPDATE` add `PERFORM pos_stock_ctx('{"reason":"import","ref_type":"import","source":"import"}'::jsonb);`, and clear it after.

- [ ] **Step 9: `pos_backup_apply`** (`20261130130000_pos_backup.sql`, around line 219): before the products update add `perform pos_stock_ctx('{"reason":"backup_restore"}'::jsonb);`, and clear it after.

- [ ] **Step 10: `pos_stats`** (latest in `20261130150000_pos_sale_cancel.sql`).
  1. Replace the gross expression with:
     ```sql
     COALESCE(SUM((i.price - COALESCE(i.unit_cost, 0)) * i.quantity - i.discount) FILTER (WHERE i.cost_known), 0)
     ```
  2. Add declarations `v_uncosted_units numeric; v_revenue_uncosted numeric;` and, after that query:
     ```sql
     SELECT COALESCE(SUM(i.uncosted_qty + i.unknown_cost_qty) FILTER (WHERE NOT i.cost_known), 0),
            COALESCE(SUM(i.price * i.quantity - i.discount) FILTER (WHERE NOT i.cost_known), 0)
       INTO v_uncosted_units, v_revenue_uncosted
       FROM pos_sale_items i JOIN pos_sales s ON s.id = i.sale_id
      WHERE s.store_id = p_store_id AND s.cancelled_at IS NULL
        AND (p_from IS NULL OR s.sale_date >= p_from) AND (p_to IS NULL OR s.sale_date <= p_to);
     ```
  3. Add `'uncosted_units', v_uncosted_units, 'revenue_uncosted', round(v_revenue_uncosted, 2)` to the returned jsonb.

- [ ] **Step 11: `pos_zakat_figures`** (`20261205120000_pos_zakat.sql`). Value trade stock from the batches. Replace the `inventory_cost` and `products_missing_cost` expressions with:
  ```sql
  'inventory_cost', COALESCE((
     SELECT round(SUM(b.remaining_qty * COALESCE(b.unit_cost, NULLIF(p.cost_price, 0), p.pos_price, p.price, 0)), 2)
       FROM pos_stock_batches b JOIN store_products p ON p.id = b.product_id
      WHERE b.store_id = p_store_id AND b.remaining_qty > 0), 0),
  'products_missing_cost', (SELECT COUNT(DISTINCT b.product_id) FROM pos_stock_batches b
      WHERE b.store_id = p_store_id AND b.remaining_qty > 0 AND b.unit_cost IS NULL),
  ```

- [ ] **Step 12:** End the file with `NOTIFY pgrst, 'reload schema';`. Commit:

```bash
git add supabase/migrations/20261205160100_pos_inventory_callers.sql
git commit -m "feat(pos/inventory): sales, purchases, repairs, import, backup go through stock context"
```

---

## Task 3: SQL scenario tests (rolled back)

**Files:** Create `/private/tmp/claude-502/-Users-hamzasafwan-blink/98d92649-8c6b-430f-af82-e4de2c55c2ac/scratchpad/inv/run.cjs` and `…/inv/scenarios.sql`.

- [ ] **Step 1: Runner** (applies both migrations + scenarios in ONE transaction, prints NOTICEs, always rolls back):

```js
const fs = require("fs");
const { Client } = require(process.env.HOME + "/blink-server/node_modules/pg");
const env = fs.readFileSync(process.env.HOME + "/blink-server/.env", "utf8");
const url = env.match(/^DATABASE_URL=(.*)$/m)[1].trim().replace(/\?pgbouncer=true/, "").replace(":6543", ":5432");
const files = process.argv.slice(2);
(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  c.on("notice", (n) => console.log("NOTICE:", n.message));
  await c.connect();
  try {
    await c.query("BEGIN");
    for (const f of files) { await c.query(fs.readFileSync(f, "utf8").replace(/NOTIFY pgrst[^;]*;/g, "")); console.log("ok", f); }
    console.log("ALL PASSED");
  } catch (e) { console.error("FAILED:", e.message); process.exitCode = 1; }
  finally { await c.query("ROLLBACK"); await c.end(); }
})();
```

- [ ] **Step 2: Scenarios** (`scenarios.sql`; each `ASSERT` raises on failure):

```sql
DO $$
DECLARE
  st uuid := (SELECT id FROM stores LIMIT 1);
  p uuid; r jsonb; sale uuid; s2 jsonb; v numeric; b1 uuid;
BEGIN
  -- product with 0 stock
  INSERT INTO store_products (store_id, title, price, blink_price, stock, review_status)
  VALUES (st, 'INV TEST', 200, 200, 0, 'approved') RETURNING id INTO p;

  -- arrivals at 100 and 150
  PERFORM pos_stock_change(st, p, 10, '{"reason":"purchase_receive","unit_cost":100,"source":"purchase_order"}');
  PERFORM pos_stock_change(st, p, 10, '{"reason":"purchase_receive","unit_cost":150,"source":"purchase_order"}');
  ASSERT (SELECT stock FROM store_products WHERE id = p) = 20, 'stock 20';

  -- sell 15 at the till: 10×100 + 5×150 = 1750 → avg 116.67
  r := pos_complete_sale(st, NULL, NULL, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 15)),
                         'cash', NULL, 0, NULL, NULL, NULL);
  sale := (r->>'sale_id')::uuid;
  ASSERT (SELECT unit_cost FROM pos_sale_items WHERE sale_id = sale) = 116.67, 'fifo cost';
  ASSERT (SELECT cost_known FROM pos_sale_items WHERE sale_id = sale), 'cost known';

  -- oversell 8 (5 left): 5×150 costed, 3 uncosted, stock -3, warning
  r := pos_complete_sale(st, NULL, NULL, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 8)),
                         'cash', NULL, 0, NULL, NULL, NULL);
  ASSERT (SELECT stock FROM store_products WHERE id = p) = -3, 'negative';
  ASSERT jsonb_array_length(r->'warnings') = 1, 'warning';
  ASSERT (SELECT uncosted_qty FROM pos_sale_items WHERE sale_id = (r->>'sale_id')::uuid) = 3, 'uncosted 3';

  -- arrival of 10 at 120 covers the 3 → the sale line becomes fully costed (5×150+3×120)/8 = 138.75
  PERFORM pos_stock_change(st, p, 10, '{"reason":"purchase_receive","unit_cost":120,"source":"purchase_order"}');
  ASSERT (SELECT stock FROM store_products WHERE id = p) = 7, 'stock 7';
  ASSERT (SELECT unit_cost FROM pos_sale_items WHERE sale_id = (r->>'sale_id')::uuid) = 138.75, 'backfilled';
  ASSERT (SELECT cost_known FROM pos_sale_items WHERE sale_id = (r->>'sale_id')::uuid), 'now known';
  ASSERT (SELECT remaining_qty FROM pos_stock_batches WHERE product_id = p AND unit_cost = 120) = 7, 'batch 7 left';

  -- cancel the first sale: 10 back to the 100 batch, 5 back to the 150 batch
  PERFORM pos_cancel_sale(st, sale, 'mistake', NULL, NULL, NULL);
  ASSERT (SELECT remaining_qty FROM pos_stock_batches WHERE product_id = p AND unit_cost = 100) = 10, 'restored 100';
  ASSERT (SELECT stock FROM store_products WHERE id = p) = 22, 'stock 22';

  -- expiry first: a batch expiring soon is used before the older ones
  PERFORM pos_stock_change(st, p, 2, jsonb_build_object('reason','adjustment_in','sub_reason','found','unit_cost',90,'expiry', (current_date + 3)::text));
  PERFORM pos_stock_change(st, p, -2, '{"reason":"adjustment_out","sub_reason":"damaged"}');
  ASSERT (SELECT remaining_qty FROM pos_stock_batches WHERE product_id = p AND unit_cost = 90) = 0, 'expiry first';

  -- merchant app style write (no context) is logged as app_edit
  UPDATE store_products SET stock = stock + 1 WHERE id = p;
  ASSERT (SELECT reason FROM pos_stock_movements WHERE product_id = p ORDER BY created_at DESC LIMIT 1) = 'app_edit', 'app_edit';

  -- unknown-cost batch then price set later back-fills the sale
  PERFORM pos_stock_change(st, p, -23, '{"reason":"adjustment_out","sub_reason":"correction"}');  -- empty it (stock 0)
  PERFORM pos_stock_change(st, p, 4, '{"reason":"adjustment_in","sub_reason":"found"}');          -- cost unknown (no cost_price)
  r := pos_complete_sale(st, NULL, NULL, jsonb_build_array(jsonb_build_object('product_id', p, 'quantity', 2)),
                         'cash', NULL, 0, NULL, NULL, NULL);
  ASSERT NOT (SELECT cost_known FROM pos_sale_items WHERE sale_id = (r->>'sale_id')::uuid), 'unknown';
  b1 := (SELECT id FROM pos_stock_batches WHERE product_id = p AND unit_cost IS NULL AND remaining_qty > 0 LIMIT 1);
  PERFORM pos_stock_batch_set_cost(st, b1, 80);
  ASSERT (SELECT unit_cost FROM pos_sale_items WHERE sale_id = (r->>'sale_id')::uuid) = 80, 'set cost backfill';
  ASSERT (SELECT cost_known FROM pos_sale_items WHERE sale_id = (r->>'sale_id')::uuid), 'known after set';

  RAISE NOTICE 'inventory scenarios passed';
END $$;
```

**Adjust the scenario to reality.**
- The `pos_complete_sale` argument order must match its real signature: `(uuid, uuid, uuid, jsonb, pos_payment_type, uuid, numeric, numeric, timestamptz, jsonb)` = store, staff, actor, items, payment_type, customer, discount, amount_paid, due_date, packs. Check the CREATE line.
- `pos_cancel_sale(store, sale, reason, note, staff, actor_name)`.
- If `store_products` requires more NOT NULL columns, add them.

- [ ] **Step 3: Run until green**

```bash
D=/private/tmp/claude-502/-Users-hamzasafwan-blink/98d92649-8c6b-430f-af82-e4de2c55c2ac/scratchpad/inv
node $D/run.cjs ~/blink-server-wt/pos-signup/supabase/migrations/20261205160000_pos_inventory_batches.sql \
  ~/blink-server-wt/pos-signup/supabase/migrations/20261205160100_pos_inventory_callers.sql $D/scenarios.sql
```
Expected: `NOTICE: inventory scenarios passed` then `ALL PASSED`. Fix the migrations (not the assertions) on failure, then commit the fixes.

- [ ] **Step 4: Repair, direct purchase and pack scenarios.** Append a second `DO` block:
  - a pack containing the product, sold: the movement covers both loose and pack units;
  - a direct purchase via `pos_direct_purchase_create`, reversed: OK; again after selling 1 → `batch_already_used`;
  - a repair add-part, then remove-part: the batch is restored.

  Build the arguments from the functions' real signatures.

---

## Task 4: Server — pure helpers, low-stock rule, Drizzle mirror

**Files:** Create `src/lib/pos-inventory.ts`, `src/lib/pos-inventory.test.ts`. Modify `src/lib/low-stock.ts`, `src/db/schema/pos.ts`.

- [ ] **Step 1: Failing test** `src/lib/pos-inventory.test.ts`:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADJUST_IN_REASONS, ADJUST_OUT_REASONS, isWeighedUnit, marginPct } from "./pos-inventory";

test("margin is profit over sell price, rounded to 1 decimal; unknown cost → null", () => {
  assert.equal(marginPct(200, 150), 25);
  assert.equal(marginPct(3, 1), 66.7);
  assert.equal(marginPct(200, null), null);
  assert.equal(marginPct(0, 10), null);
});

test("adjustment reasons", () => {
  assert.deepEqual(ADJUST_IN_REASONS, ["found", "customer_return", "opening", "correction"]);
  assert.deepEqual(ADJUST_OUT_REASONS, ["damaged", "lost", "expired", "theft", "own_use", "correction"]);
});

test("weighed units", () => {
  assert.equal(isWeighedUnit("kg"), true);
  assert.equal(isWeighedUnit("each"), false);
  assert.equal(isWeighedUnit(null), false);
});
```

- [ ] **Step 2:** `npx tsx --test src/lib/pos-inventory.test.ts` → FAIL (module not found).

- [ ] **Step 3: Implement** `src/lib/pos-inventory.ts`:

```ts
// Blink POS inventory — pure rules (no I/O). Stock itself only changes in SQL
// (trigger pos_stock_track, migration 20261205160000).
export const ADJUST_IN_REASONS = ["found", "customer_return", "opening", "correction"] as const;
export const ADJUST_OUT_REASONS = ["damaged", "lost", "expired", "theft", "own_use", "correction"] as const;
export type AdjustInReason = (typeof ADJUST_IN_REASONS)[number];
export type AdjustOutReason = (typeof ADJUST_OUT_REASONS)[number];

const WEIGHED = new Set(["kg", "g", "l", "ml", "m"]);
export const isWeighedUnit = (u: string | null | undefined) => !!u && WEIGHED.has(u);

/** Margin % = (price − cost) / price. Null when the cost is unknown or the price is 0. */
export function marginPct(price: number, cost: number | null | undefined): number | null {
  if (cost == null || !(price > 0)) return null;
  return Math.round(((price - cost) / price) * 1000) / 10;
}
```

- [ ] **Step 4:** Run the test → PASS.

- [ ] **Step 5: Low-stock rule.** In `src/lib/low-stock.ts`, where the threshold is computed (`min_stock` if > 0, else 5), select `sale_unit` too. Use threshold `0` (no alert) for weighed units when `min_stock` is 0:

```ts
const threshold = Number(p.min_stock) > 0 ? Number(p.min_stock) : isWeighedUnit(p.sale_unit) ? 0 : DEFAULT_THRESHOLD;
if (!(threshold > 0)) continue;
```

Match the file's real variable names, and add `sale_unit` to its select.

- [ ] **Step 6: Drizzle mirror.** In `src/db/schema/pos.ts`:
  - add `posStockBatches` and `posStockMovements` `pgTable`s with the columns of Task 1, in the style of the existing tables (`money`, `qty`, `ts`, `storeId()`, `staffRef()`, `actorRef()`);
  - add to `posSaleItems`: `uncostedQty: qty("uncosted_qty").notNull().default(0)`, `unknownCostQty: qty("unknown_cost_qty").notNull().default(0)`, `costKnown: boolean("cost_known").generatedAlwaysAs(sql\`uncosted_qty = 0 AND unknown_cost_qty = 0\`)`.

- [ ] **Step 7:** `npx tsc --noEmit -p .` → 0 errors. Commit `feat(pos/inventory): helpers, weighed-unit low-stock rule, schema mirror`.

---

## Task 5: Server — stock endpoints

**Files:** Create `src/validators/pos-inventory.ts` and `src/routes/pos/catalog/stock.ts`. Modify `src/routes/pos/catalog/index.ts`.

- [ ] **Step 1: Validators** `src/validators/pos-inventory.ts`:

```ts
import { z } from "../openapi";
import { ADJUST_IN_REASONS, ADJUST_OUT_REASONS } from "../lib/pos-inventory";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");

export const PosStockBatch = z.object({
  id: z.string().uuid(), received_qty: z.number(), remaining_qty: z.number(), covered_qty: z.number(),
  unit_cost: z.number().nullable(), expiry_date: z.string().nullable(),
  source: z.string(), source_id: z.string().nullable(), supplier_id: z.string().nullable(), received_at: z.string(),
}).openapi("PosStockBatch");

export const PosStockMovement = z.object({
  id: z.string().uuid(), qty_change: z.number(), qty_before: z.number(), qty_after: z.number(),
  reason: z.string(), sub_reason: z.string().nullable(), ref_type: z.string().nullable(), ref_id: z.string().nullable(),
  uncosted_qty: z.number(), unknown_cost_qty: z.number(), cost_total: z.number(),
  reversed_at: z.string().nullable(), note: z.string().nullable(), staff_id: z.string().nullable(),
  staff_name: z.string().nullable(), created_at: z.string(),
}).openapi("PosStockMovement");

export const PosProductStock = z.object({
  stock: z.number(), owed: z.number().openapi({ description: "Units sold past zero, not yet covered" }),
  avg_cost: z.number().nullable(), last_cost: z.number().nullable(), value_at_cost: z.number(),
  unknown_qty: z.number().openapi({ description: "On-shelf units whose buy price is unknown" }),
  batches: z.array(PosStockBatch), movements: z.array(PosStockMovement),
}).openapi("PosProductStock");

export const posStockQuery = z.object({ reason: z.string().optional() });

export const posAdjustStockBody = z.discriminatedUnion("direction", [
  z.object({
    direction: z.literal("in"), qty: z.number().positive().max(1_000_000),
    sub_reason: z.enum(ADJUST_IN_REASONS), unit_cost: z.number().positive().max(100_000_000).optional(),
    expiry_date: day.optional(), note: z.string().trim().max(300).optional(),
  }),
  z.object({
    direction: z.literal("out"), qty: z.number().positive().max(1_000_000),
    sub_reason: z.enum(ADJUST_OUT_REASONS), note: z.string().trim().max(300).optional(),
  }),
]).openapi("PosAdjustStockBody");

export const PosAdjustStockResponse = z.object({ stock: z.number(), movement: PosStockMovement }).openapi("PosAdjustStockResponse");
export const posBatchCostBody = z.object({ unit_cost: z.number().positive().max(100_000_000) }).openapi("PosBatchCostBody");
export const PosBatchCostResponse = z.object({ batch_id: z.string().uuid(), unit_cost: z.number() }).openapi("PosBatchCostResponse");
```

- [ ] **Step 2: Routes** `src/routes/pos/catalog/stock.ts`. Same conventions as `library.ts`: `createRoute`, `security: bearer`, `tags: ["pos"]`, `middleware: [requirePosRole("manager")] as const`, store from `getPos(c)`.
  - `GET /products/{id}/stock`:
    1. Load the product (`id, stock, cost_price`) with `.eq("store_id", storeId)`; 404 if missing.
    2. Load batches `remaining_qty > 0` ordered `expiry_date asc nulls last, received_at asc`, plus the last 20 empty ones.
    3. Load the latest 200 movements (filter `reason` if given) with `staff:pos_staff(name)`, mapping `staff_name`.
    4. Call `supabaseAdmin.rpc("pos_product_cost_summary", { p_store: storeId, p_ids: [id] })`.
    5. Return `{ stock, owed: max(0, -stock), avg_cost, last_cost: cost_price || null, value_at_cost, unknown_qty, batches, movements }`.
  - `POST /products/{id}/stock/adjust`:
    1. Build `ctx = { reason: direction === "in" ? "adjustment_in" : "adjustment_out", sub_reason, note, staff: staff?.id ?? null, actor: c.get("userId"), source: "adjustment", unit_cost, expiry: expiry_date }`.
    2. Call `rpc("pos_stock_change", { p_store, p_product: id, p_delta: direction === "in" ? qty : -qty, p_ctx: ctx })`.
    3. Map `POS|code|msg` errors to 400 (same helper as `sales/complete.ts` — reuse its parser if exported; otherwise split on `|`).
    4. For `out`, call `notifyLowStock(storeId, [{ productId: id, before: movement.qty_before }])`.
    5. Return `{ stock: movement.qty_after, movement }`.
  - `PATCH /stock/batches/{id}`: `rpc("pos_stock_batch_set_cost", { p_store, p_batch, p_cost })` → `{ batch_id, unit_cost }`; errors → 400/404.

- [ ] **Step 3: Mount.** In `src/routes/pos/catalog/index.ts` add `import stock from "./stock";` and `app.route("/", stock);`, as for the other sub-files.

- [ ] **Step 4:** `npx tsc --noEmit -p .` → 0. Commit `feat(pos/inventory): stock detail, adjust, batch cost endpoints`.

---

## Task 6: Server — product list fields, PATCH stock, sale warnings, online orders, stats

**Files:** Modify `src/routes/pos/catalog/shared.ts` (`productDto` / list mapping), `products-read.ts`, `product-ops.ts`, `src/validators/pos-catalog.ts`, `src/routes/pos/sales/complete.ts`, `src/routes/orders/create.ts`, the stats route that calls `pos_stats` (`grep -rn '"pos_stats"' src/routes`), and the stats validator.

- [ ] **Step 1: `PosProductSchema`** (validators/pos-catalog.ts) — add:

```ts
avg_cost: z.number().nullable().openapi({ description: "Average buy price of the units on the shelf (batches); null when unknown" }),
last_cost: z.number().nullable().openapi({ description: "Last / default buy price (store_products.cost_price)" }),
margin_pct: z.number().nullable().openapi({ description: "Till price vs avg (else last) buy price" }),
owed: z.number().openapi({ description: "Units sold past zero, not yet covered by an arrival" }),
unknown_cost_qty: z.number().openapi({ description: "On-shelf units with no buy price" }),
next_expiry: z.string().nullable(),
```

Add `filter` values `no_cost` and `negative` to `posListProductsSchema`.

- [ ] **Step 2: Fill them.** Wherever products are mapped to DTOs (list and single), batch-load `rpc("pos_product_cost_summary", { p_store: storeId, p_ids: ids })` once per request and merge:
  - `avg_cost`, `next_expiry`, `unknown_cost_qty = unknown_qty ?? 0`;
  - `last_cost = cost_price > 0 ? cost_price : null`;
  - `owed = max(0, -stock)`;
  - `margin_pct = marginPct(tillPrice, avg_cost ?? last_cost)`.

  Filters:
  - `negative` → `.lt("stock", 0)`;
  - `no_cost` → products whose `cost_price` is null or 0 **or** that have a null-cost batch with stock left. Query the ids first: `select product_id from pos_stock_batches where store_id = storeId and remaining_qty > 0 and unit_cost is null`, then `.or(\`cost_price.is.null,cost_price.eq.0,id.in.(${ids})\`)`. Use the plain-or form when `ids` is empty.

- [ ] **Step 3: PATCH ignores stock.** In `product-ops.ts` (around line 156), remove `stock` from the update payload. Stock now only changes through `/stock/adjust`. In `posUpdateProductSchema`, drop `stock` from the update schema. `productWriteFields` is shared with create, so override with `stock: z.never().optional()`, or build the update object without it. On **create**, `stock` stays: the insert trigger turns it into an `opening` batch at `cost_price`, with the product's `expiry_date`.

- [ ] **Step 4: Sale warnings.** In `sales/complete.ts`:
  - add `warnings: { product_id: string; title: string; stock_after: number }[]` to the result type and pass it through in the 200/201 JSON;
  - add `warnings` to the response schema;
  - remove `insufficient_stock` from the documented codes.

- [ ] **Step 5: Online orders.** In `src/routes/orders/create.ts`, replace the per-product block (around lines 390–398):

```ts
const before = Number(p.stock ?? 0);
const stock = Math.max(0, before - qty);
await supabaseAdmin.from("store_products").update({ stock }).eq("id", p.id);
```

with:

```ts
const before = Number(p.stock ?? 0);
await supabaseAdmin.rpc("pos_stock_change", {
  p_store: storeId, p_product: p.id, p_delta: -qty,
  p_ctx: { reason: "online_order", ref_type: "order", ref_id: orderId },
});
```

Use the real variable names for the store id and order id in that function. Keep the `before` value for `notifyLowStock`. Stock may now go negative (oversold); the next arrival covers it.

- [ ] **Step 6: Stats.** Pass `uncosted_units` and `revenue_uncosted` from `pos_stats` through the stats route and its Zod response (`z.number()`, description "Sold units without a buy price — profit excludes them").

- [ ] **Step 7:** Run `npx tsc --noEmit -p .`, `npm test` (all pass), then `npm run openapi`. Commit `feat(pos/inventory): product cost fields, stock-free PATCH, sale warnings, online orders tracked`.

---

## Task 7: POS — types, helpers, server actions

**Files (safwanPos):** Create `src/lib/blink/types/inventory.ts`, `src/lib/inventory.ts`, `src/lib/__tests__/inventory.test.ts` (or match the repo's vitest location; check `vitest.config`), `src/app/inventory/stock-actions.ts`. Modify `src/lib/blink/types/catalog.ts` (new product fields).

- [ ] **Step 1: Types.** In `types/inventory.ts`, mirror `PosStockBatch`, `PosStockMovement`, `PosProductStock` and the adjust body from Task 5. In `types/catalog.ts`, add the 6 new product fields from Task 6 step 1.

- [ ] **Step 2: Failing vitest** for `src/lib/inventory.ts`:

```ts
import { describe, expect, it } from "vitest";
import { marginPct, movementLabelKey } from "@/lib/inventory";

describe("inventory helpers", () => {
  it("margin", () => {
    expect(marginPct(200, 150)).toBe(25);
    expect(marginPct(200, null)).toBeNull();
  });
  it("labels", () => {
    expect(movementLabelKey("sale", null)).toBe("inventory.stock.reason.sale");
    expect(movementLabelKey("adjustment_out", "damaged")).toBe("inventory.stock.sub.damaged");
  });
});
```

- [ ] **Step 3: Implement** `src/lib/inventory.ts`:

```ts
export function marginPct(price: number, cost: number | null | undefined): number | null {
  if (cost == null || !(price > 0)) return null;
  return Math.round(((price - cost) / price) * 1000) / 10;
}
/** i18n key for a movement row: the sub-reason when there is one (adjustments), else the reason. */
export function movementLabelKey(reason: string, sub: string | null): string {
  return sub ? `inventory.stock.sub.${sub}` : `inventory.stock.reason.${reason}`;
}
export const ADJUST_IN_REASONS = ["found", "customer_return", "opening", "correction"] as const;
export const ADJUST_OUT_REASONS = ["damaged", "lost", "expired", "theft", "own_use", "correction"] as const;
```

Run vitest → PASS.

- [ ] **Step 4: Server actions** `src/app/inventory/stock-actions.ts` (pattern: `src/app/zakat/actions.ts`):
  - `getProductStock(id, reason?)` → `blinkFetch<ProductStock>(\`/pos/catalog/products/${id}/stock\`, { query: reason ? { reason } : undefined })`;
  - `adjustStock(id, body)` → POST `/stock/adjust`;
  - `setBatchCost(batchId, unit_cost)` → PATCH `/pos/catalog/stock/batches/${batchId}`.

  Guard: role `ADMIN` (owner/manager). Errors via `apiMessage`. Mutations call `revalidatePath("/inventory")`.

- [ ] **Step 5:** tsc + vitest. Commit `feat(inventory): stock types, helpers, actions`.

---

## Task 8: POS — product form "Prices & stock"

**Files:** Create `src/components/inventory/price-margin.tsx`. Modify `src/components/inventory/product-form.tsx` and the product actions (the create/update payload builders in `src/app/inventory/actions.ts` or wherever `pos_price`/`online_price`/`cost_price`/`stock` are sent; grep `online_price`).

- [ ] **Step 1: `PriceMargin`** component: props `{ price: number; cost: number | null }`. Renders a small muted badge `+{formatCurrency(price - cost)} · {marginPct}%`, red when the margin is negative, and "—" when the cost is null. Use `useCurrency().formatCurrency` and `marginPct` from `@/lib/inventory`.

- [ ] **Step 2: Form section**, with header "Prices & stock" (`inventory.form.pricesStock`), in this order:
  1. **Buy price**.
     - **Edit:** read-only text showing `avg_cost` ("Average of stock on hand") and `last_cost` ("Last purchase"). When `unknown_cost_qty > 0` or both costs are null, show a badge "No buy price"; it links to the Stock tab, where batch costs can be set.
     - **Create:** an editable input `cost_price` labelled "Buy price of the opening stock", with no 0 default (empty = unknown, sent as `null`). The form currently defaults cost to 0 (product-form.tsx:113); change it to `undefined`.
  2. **Till price** (`pos_price`): **required**, > 0. Prefill on edit with `product.pos_price ?? product.online_price`. Show `<PriceMargin price={till} cost={avg_cost ?? last_cost ?? enteredCost} />`.
  3. **Online price**: the existing field, the existing review hints and status, unchanged. On create it defaults to the till price until the user edits it (track a `touched` flag). Show `PriceMargin` too. Library products keep their rules.
  4. **Stock**.
     - **Edit:** read-only value, with "{owed} oversold" in red when `owed > 0`, an **Adjust stock** button (opens the Task 9 dialog) and a "View history" link to the Stock tab.
     - **Create:** "Opening stock" (step 0.001 for weighed units, as today) plus an optional "Expiry date", sent as the product's `expiry_date` (the insert trigger uses it for the opening batch).

  Remove `stock` from the update payload.
- [ ] **Step 3:** tsc + lint on the changed files. Commit `feat(inventory): product form shows buy/till/online prices with margins; stock via adjust`.

---

## Task 9: POS — Adjust stock dialog + Stock tab

**Files:** Create `src/components/inventory/adjust-stock-dialog.tsx` and `src/components/inventory/product-stock-tab.tsx`. Modify the product detail view to add a "Stock" tab: find where the product sheet/page renders tabs or sections (`grep -rn "product-pricing-panel" src/components/inventory`) and add the tab beside it.

- [ ] **Step 1: Dialog** (react-hook-form + zod, shadcn `Dialog`):
  - A toggle **Add / Remove**.
  - Qty (step 0.001 for weighed `sale_unit`, else 1).
  - Reason select from `ADJUST_IN_REASONS` / `ADJUST_OUT_REASONS`, labelled `inventory.stock.sub.*`.
  - For Add: buy price (default `last_cost`) and expiry.
  - Note.
  - For Remove: a preview line "Stock after: X".
  - Submit → `adjustStock`, then a toast and `onDone()`.
  - Owner/manager only (the page is already gated).

- [ ] **Step 2: Stock tab**: loads `getProductStock(id)` and shows:
  - **Summary**: stock, oversold, average buy price, value at cost, units with no buy price.
  - **Batches table**:
    - columns: received date, source (`inventory.stock.source.*`), left / received, buy price, expiry;
    - the expiry is red when past, amber within 30 days;
    - a batch with an unknown price has a small "Set price" button, which opens a mini dialog and calls `setBatchCost`.
  - **History table**:
    - columns: date/time, reason (`movementLabelKey`), change (+green / −red), before → after, cost, by (`staff_name` or "Owner"), note;
    - a "reversed" muted badge when `reversed_at` is set;
    - a reason filter select.

  RTL: logical classes only; numbers in LTR spans (`dir="ltr"`) for "before → after".
- [ ] **Step 3:** tsc + lint + the rtl-classes vitest. Commit `feat(inventory): adjust stock dialog and stock tab (batches + history)`.

---

## Task 10: POS — inventory list, till warning, purchases, stats

**Files:** the inventory table/list component (`grep -rn "min_stock\|lowStock" src/components/inventory/*table*`), the list filter UI, the till checkout handler (`grep -rn "/pos/sales" src/app src/components`), `src/components/purchases/direct-purchase-form.tsx`, the PO receive dialog (`grep -rn "receive" src/components/purchases`), and the stats/home profit card (`grep -rn "profit" src/components/stats src/components/home`).

- [ ] **Step 1: List.**
  - Add columns "Buy price" (`avg_cost ?? last_cost`, or a "—" badge) and "Margin" (`margin_pct`%, red if < 0).
  - Add filter options "No buy price" (`filter=no_cost`) and "Oversold" (`filter=negative`).
  - Products with `owed > 0` get a red "−{owed}" stock badge.
- [ ] **Step 2: Till.** After a successful sale, when `warnings.length > 0`, show a non-blocking toast "Sold past zero: {title} (stock {stock_after})" per product, max 3. Remove any client-side block that prevents adding an out-of-stock item to the cart, if one exists: grep `insufficient` / `outOfStock` in `src/components/pos`. Keep only a visual "0 in stock" hint.
- [ ] **Step 3: Direct purchase.**
  - Replace the "Update product cost/sale price" checkbox (`direct-purchase-form.tsx:148`, default off at :48) with an optional per-line **"New till price"** number input. It shows `PriceMargin` against the line cost and is sent as `new_pos_price`.
  - Add an optional per-line **Expiry**, sent as `expiry_date`. Remove `update_product` from the payload.
  - **PO receive dialog:** optional expiry per line, sent as `expiry_date` in each received line.
  - Check that the server action schemas pass these fields through.
- [ ] **Step 4: Stats.** When `uncosted_units > 0`, show under the profit figure: "Profit is incomplete: {n} units were sold without a buy price ({revenue} in sales not counted)", with a link to `/inventory?filter=no_cost`.
- [ ] **Step 5: i18n.** Add every new key to `src/locales/{en,fr,ar}/*.json` (inventory, purchases, pos, stats namespaces as used). Arabic and French must be proper translations. Keys: `inventory.form.pricesStock`, `.buyPrice`, `.avgCost`, `.lastCost`, `.noBuyPrice`, `.tillPrice`, `.tillRequired`, `.openingStock`, `.openingCost`, `.openingExpiry`, `.adjust`, `.viewHistory`, `.oversold`; `inventory.stock.*` (title, summary labels, batches/history column headers, `reason.<each of the 15 reasons>`, `sub.<9 sub-reasons>`, `source.<7 sources>`, `setPrice`, `reversed`, `add`, `remove`, `stockAfter`, `saved`); `inventory.filters.noCost`, `.oversold`; `inventory.columns.buyPrice`, `.margin`; `pos.soldPastZero`; `purchases.newTillPrice`, `.expiry`; `stats.profitIncomplete`.
- [ ] **Step 6:** Run `npx tsc --noEmit -p .`, `npx vitest run`, and eslint on the changed dirs. Commit `feat(inventory): list costs/margins + filters, till oversell warning, purchase till price + expiry, incomplete-profit notice`.

---

## Task 11: Whole-branch review

- [ ] Request one code review of both branches' diffs (superpowers:requesting-code-review) and fix what it finds. In particular check:
  - every `pos_stock_ctx(...)` set is cleared;
  - no TS path still writes `stock` except product create and the merchant app (both trigger-logged);
  - RTL classes;
  - all i18n keys are present in 3 locales.

## Task 12: Deploy server + migration

- [ ] Run the Task 3 scenarios one final time (rolled back) → ALL PASSED.
- [ ] Apply both migrations with the zakat `apply.cjs` runner (one transaction each, history row), in order: `20261205160000`, then `20261205160100`.
- [ ] Rebase `feat/inventory-a` on `origin/main`, then `npm version patch --no-git-tag-version`, `npm run openapi`, commit `chore(release): blink-server vX`, `git push origin HEAD:main`. Wait for `/health` to report the version.

## Task 13: Deploy POS

- [ ] Rebase POS `feat/inventory-a` onto `origin/feat/blink-pos` and push it to `feat/blink-pos`. Run `vercel deploy --prod --yes` from the worktree (`.vercel` linked to `blink-pos`), then `vercel inspect blink-pos-dz.vercel.app` → Ready.

## Task 14: Live test (owner's store) + cleanup + wiki

- [ ] In Chrome on `/inventory`:
  1. Create a test product with opening stock 5 at 100, till 150. The margin shows 33.3%.
  2. Direct purchase 5 at 120 with expiry. Sell 7 at the till: cost (5×100 + 2×120) / 7 = 105.71 on the sale line.
  3. Adjust −1 damaged.
  4. The Stock tab shows 3 batches and the history.
  5. Oversell by 2 → warning toast.
  6. Cancel the sale → batches restored.
- [ ] Delete the test product: batches cascade; movements keep the title. Leave no test sales, cancelling or deleting them.
- [ ] Update `~/Documents/Obsidian Vault/blink/wiki/entities/blink-pos.md`: inventory section (tables, trigger + ctx, reasons, oversell, backfill, endpoints). Append to `log.md`.
