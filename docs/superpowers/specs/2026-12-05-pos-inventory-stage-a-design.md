# Blink POS inventory, stage A: batches, stock history, real buy prices

Date: 2026-12-05 · Repos: blink-server (DB + API), safwanPos (POS UI) · Status: approved design

Stage A of 3. B: stock counts, receiving improvements, reorder list, expiry alerts. C: reports (stock value, margin, dead stock), store transfers, bulk price changes. B and C build on the tables defined here.

## 1. Problem

Today (audit, 2026-12-05):

- Stock is overwritten from the product form with no reason, and imports add stock silently. There is no stock history and no way to answer "why is it 3?".
- Each delivery overwrites `store_products.cost_price` for the stock already on the shelf. Profit on older stock is wrong.
- A product with no buy price has `pos_sale_items.unit_cost = null`, and reports read null as 0, so profit is inflated. Most products have no buy price.
- The form does not show the till price clearly. The till silently falls back to the online price, and nothing shows a margin.
- "Update product" on a direct purchase sets the till price to cost × 1.2 without telling the merchant.
- Online orders (`routes/orders/create.ts`) and the merchant app write `stock` directly.

## 2. Decisions (agreed with the owner)

| Topic | Decision |
|---|---|
| Buy price | **Each arrival is its own batch** with its own buy price. Profit and every stock operation use the batch's own cost. |
| Batch order | Batches with an expiry date go first, earliest expiry first (FEFO). Then the oldest batch (FIFO). |
| Out of stock at the till | **Allowed, with a warning.** Stock goes negative. Those units are "not costed" until the next arrival covers them. |
| Sell prices | **Till price required.** Online price defaults to the till price, can differ, and is still reviewed by Blink. Each price shows its margin. |
| Architecture | Batch and history tables, plus **one central SQL function** that every stock writer calls. Approach 1 of 3. |

## 3. Data model (migration `2026120515xxxx_pos_inventory_batches.sql`)

### 3.1 `pos_stock_batches`
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| store_id | uuid → stores, cascade | |
| product_id | uuid → store_products, **cascade** | a deleted product takes its batches with it; history keeps `product_title` |
| received_qty | numeric(12,3) | > 0 |
| remaining_qty | numeric(12,3) | ≥ 0, ≤ received_qty |
| unit_cost | numeric(12,2) null | null = buy price unknown |
| expiry_date | date null | |
| source | text check | `opening`, `purchase_order`, `direct_purchase`, `adjustment`, `import`, `return`, `backfill` |
| source_id | uuid null | PO id / direct purchase id / movement id |
| supplier_id | uuid null → pos_suppliers, set null | |
| received_at | timestamptz | FIFO key |
| created_at | timestamptz | |

Indexes: `(product_id, remaining_qty > 0)` partial index ordered by `(expiry_date nulls last, received_at, id)`, and `(store_id, expiry_date)`.

### 3.2 `pos_stock_movements` (append-only)
| column | type | notes |
|---|---|---|
| id | uuid pk | |
| store_id, product_id | uuid | product_id set null on delete; `product_title` snapshot |
| qty_change | numeric(12,3) | signed, never 0 |
| qty_before, qty_after | numeric(12,3) | `store_products.stock` around the change |
| reason | text check | see 3.3 |
| sub_reason | text null | for adjustments: `damaged`, `lost`, `expired`, `theft`, `own_use`, `found`, `customer_return`, `correction`, `opening` |
| ref_type, ref_id | text, uuid null | `sale`, `sale_item`, `order`, `purchase_order`, `direct_purchase`, `repair_job`, `import`, `app_edit` |
| batches | jsonb | `[{batch_id, qty, unit_cost}]`: batches consumed (out) or created (in) |
| uncosted_qty | numeric(12,3) default 0 | units taken out with no batch behind them (stock went negative) |
| cost_total | numeric(14,2) null | Σ batch qty × unit_cost; null when any part is unknown |
| note | text null | |
| staff_id, actor_user_id | uuid null | who |
| created_at | timestamptz | |

Indexes: `(store_id, product_id, created_at desc)` and `(store_id, reason, created_at desc)`.

### 3.3 Reasons
`sale`, `sale_cancel`, `online_order`, `online_order_cancel`, `purchase_receive`, `direct_purchase`, `direct_purchase_reverse`, `purchase_receive_reverse`, `repair_part`, `repair_part_return`, `adjustment_in`, `adjustment_out`, `import`, `opening`, `app_edit`, `backup_restore`.

### 3.4 Negative stock ("not costed" units)
When an `out` takes more than the batches hold, the rest is recorded on the movement as `uncosted_qty`, and `store_products.stock` goes negative. The product keeps an **owed** count: `stock_owed = max(0, −stock)`, derived and not stored. The next `in` first **covers the owed units**:
- it creates its batch with `remaining_qty = received − owed_covered`;
- it records, on the movement, which earlier uncosted sale lines it covered, and back-fills their cost: `pos_sale_items.unit_cost` is set from this batch, oldest uncosted lines first, and `cost_known` becomes true.

This makes profit complete once stock is replenished, without blocking the till. Only POS sale lines are back-filled: online orders do not feed POS profit, and their uncosted units are simply covered.

### 3.5 Columns added to existing tables
- `pos_sale_items.cost_known boolean not null default true`. It is false while any unit of the line has no known cost. `unit_cost` then holds the cost of the known part, averaged over the known qty only, and `uncosted_qty numeric(12,3) default 0`.
- `pos_sale_items.batches jsonb`: the batches consumed, so a cancelled sale restores exactly those batches.
- Online order items: a `stock_batches jsonb` column on the order item table (the name is fixed in the plan), for the same reason.
- `store_products.cost_price` **keeps its meaning: last/default buy price.** It is used for stock added by hand when no price is typed, and it stays compatible with the invoice scanner (`pos_save_invoice_scan` "keep cost"). The **average buy price** shown in the UI is computed from the remaining batches when read.

## 4. Central functions (plpgsql, service_role only, like every pos_* function)

- `pos_stock_in(p_store, p_product, p_qty, p_unit_cost, p_expiry, p_source, p_source_id, p_supplier, p_reason, p_sub_reason, p_ref_type, p_ref_id, p_note, p_staff, p_actor) returns jsonb`. Locks the product row, covers owed units first (3.4), inserts the batch, updates `stock`, writes the movement, and returns `{movement_id, batch_id, stock_before, stock_after}`.
- `pos_stock_out(p_store, p_product, p_qty, p_reason, p_sub_reason, p_ref_type, p_ref_id, p_note, p_staff, p_actor, p_allow_negative boolean) returns jsonb`. Locks the product and its batches, then consumes the batches (expiry first, then oldest). Anything left over becomes `uncosted_qty` when `p_allow_negative` is true; otherwise it raises `insufficient_stock`. It updates `stock`, writes the movement, and returns `{movement_id, batches, uncosted_qty, cost_total, stock_before, stock_after}`.
- `pos_stock_restore(p_store, p_product, p_batches jsonb, p_uncosted, ...)`. Puts units back into the batches they came from (a cancel or reverse). A batch that no longer exists is recreated with the same cost. Uncosted units restored simply raise stock.
- `pos_stock_adjust(...)`. Wrapper for the Adjust stock dialog: `in` with a cost and expiry, or `out` with a sub-reason.
- `pos_stock_set(p_store, p_product, p_new_qty, p_reason='app_edit', ...)`. Turns an absolute "stock = N" from the merchant app or online flows into an `in` (unknown cost → `cost_price`) or an `out` of the difference.

### 4.1 Rewritten callers (same names and signatures; behaviour now goes through the functions above)
- `pos_complete_sale`: each line (and each pack component) calls `pos_stock_out(... allow_negative => true)`. `unit_cost` comes from the batches consumed. Lines record `batches`, `cost_known` and `uncosted_qty`. It no longer raises `insufficient_stock`; it returns a `warnings` array (`{product_id, stock_after}`) when stock went negative.
- `pos_cancel_sale`, `pos_delete_sale`: `pos_stock_restore` from the line's `batches`.
- `pos_purchase_order_receive`: `pos_stock_in` per line, with the line cost and an optional expiry (new optional `expiry_date` per received line), supplier set. Still sets `cost_price` = line cost (last price).
- `pos_direct_purchase_create`: `pos_stock_in` per line. **Remove the hard-coded `pos_price = cost × 1.2`.** A new optional per-line `new_pos_price` sets the till price when given.
- `pos_direct_purchase_delete`: reverse = `out` from **that purchase's own batches only**. It is refused with code `batch_already_used` if any of those batches was partly consumed. Today's check is `stock_too_low`, which only looks at total stock.
- `pos_purchase_order_delete`: unchanged for pending POs. A received PO cannot be deleted (as today).
- `pos_repair_add_part` / `pos_repair_remove_part` / repair cancel/delete: out/restore. The part's cost comes from the batches consumed, not from the latest price history.
- `pos_part_purchase_*` (repair part purchases): in/out like direct purchases.
- `pos_add_stock` (CSV import on an existing barcode): `pos_stock_in(reason 'import')` at the file's cost, or `cost_price` if none.
- `pos_save_invoice_scan`: no change needed. It calls the purchase functions.
- `pos_backup_apply`: after restoring products, rebuild batches (one `backfill` batch per product at `cost_price`) and write one `backup_restore` movement per product. Batch-level backup/restore is out of scope.
- `pos_stats` and the AI report: profit is computed on costed units only, `(quantity − uncosted_qty) × (price − unit_cost)`. They return `uncosted_units` and `revenue_uncosted` so the UI can show "profit incomplete".

### 4.2 TypeScript writers moved to RPC
- `routes/orders/create.ts`: replace `update({stock})` with `pos_stock_out(reason 'online_order', ref order, allow_negative true)` per item, storing the batches on the order item. Restock on order cancel (if the code restocks; checked in the plan) uses `pos_stock_restore`.
- Merchant app product create/update (`routes/merchant/products-create.ts`, `products-update.ts`, library add): an initial stock is an `opening` `in`. A changed `stock` is `pos_stock_set(reason 'app_edit')`. The API contract stays the same, so no app release is needed.
- POS catalog (`routes/pos/catalog/product-ops.ts`, `library.ts`): create with stock is an `opening` `in` at the entered buy price and expiry. **PATCH no longer accepts `stock`** (stock changes only through `/stock/adjust`). The POS UI is updated in the same release.

### 4.3 Backfill (in the migration)
For every `store_products` row with `stock > 0`: one `opening` batch of `stock` units at `cost_price` (null when unknown or 0), `received_at = now()`, plus one `opening` movement. Products with `stock < 0`, if any, stay as owed. Existing `pos_sale_items` keep their `unit_cost`; `cost_known = unit_cost is not null`.

## 5. API (blink-server, `/pos/catalog`, manager role unless noted)
- `GET /products/{id}/stock` → `{ stock, owed, avg_cost, last_cost, value_at_cost, batches[], movements[] (latest 200, filter ?reason=) }`.
- `POST /products/{id}/stock/adjust` body `{ direction: "in"|"out", qty, sub_reason, unit_cost?, expiry_date?, note? }` → `{ stock, movement }`.
- `GET /products` (list) adds `avg_cost`, `margin_pct` (till price vs avg cost, null when unknown) and the filters `filter=no_cost|negative`.
- `PosProductSchema`: add `avg_cost`, `last_cost` (= cost_price), `owed`; `price` keeps "till price = coalesce(pos_price, price)" until the POS form always sends a till price.
- Sale completion response: add `warnings[]`.

## 6. POS UI (safwanPos)
- **Product form, "Prices & stock" section:**
  - Buy price: avg of remaining batches, plus last price, plus a "no buy price" badge. Read-only once batches exist. On create it is the opening batch's price.
  - Till price: **required**, with live margin "+X DA · Y%". Existing products are prefilled with `coalesce(pos_price, price)`. The DB is not back-filled, so nothing changes until the merchant saves.
  - Online price: defaults to the till price, has its own margin, and shows the existing review status and notes. Library products keep their rules.
  - Stock: read-only, with an **Adjust stock** button. On create, there are "Opening stock + buy price + expiry" fields.
- **Adjust stock dialog** (owner/manager): Add or Remove. Add asks for qty, buy price (defaults to last), expiry, reason (found / customer return / opening / correction), and note. Remove asks for qty, reason (damaged / lost / expired / theft / own use / correction), and note, and previews the cost removed.
- **Product page, "Stock" tab:**
  - batches table (left/received, buy price, expiry — red when past —, source, date);
  - history table (date, reason, change, before → after, who, linked sale/PO/purchase), with a reason filter.
- **Inventory list:** buy price and margin % columns; "No buy price" and "Negative stock" filters; a badge on products with owed units.
- **Till:** an out-of-stock item still sells, with a non-blocking warning toast from the sale `warnings`.
- **Direct purchase form:** "Update product" becomes an optional **new till price** input per line, with margin shown. The ×1.2 rule is removed. Optional expiry per line. PO receive also gets an optional expiry per line.
- **Stats / home / reports:** when `uncosted_units > 0`, show "Profit incomplete — N units sold without a buy price".
- All strings in en / fr / ar; RTL-safe classes only.

## 7. Low stock
`notifyLowStock` is called after every `out` path that can cross the threshold, including adjustments and app edits. The default threshold (5 when `min_stock = 0`) applies only to `sale_unit = each/box/pack`; weighed units (kg, g, l, ml, m) alert only when `min_stock > 0`.

## 8. Testing
- SQL scenarios run against the cloud DB **inside a transaction that is always rolled back** (`scratchpad` runner, as for zakat):
  - two arrivals at 100 and 150, then a sale of 15, giving cost 10×100 + 5×150;
  - an expiry batch consumed before an older batch without expiry;
  - a sale beyond stock: negative stock and uncosted units, then an arrival covers them and back-fills `unit_cost`;
  - a sale cancel restoring the exact batches;
  - a direct purchase reverse refused after part of it was sold;
  - pack components each taking from their own batches;
  - a repair part cost coming from a batch;
  - an import adding a batch;
  - `pos_stock_set` up and down;
  - backfill on a copy of the busiest store.
- Unit tests (node:test) for the pure TS helpers: margin, avg cost, and the reason labels map.
- POS: tsc, vitest, lint, then a live test on the owner's store (create product with opening stock, receive, sell across batches, adjust, history), and clean up afterwards.

## 9. Rollout
1. Migration (tables, functions, rewritten callers, backfill), applied with a history row.
2. blink-server release (RPC wiring, new endpoints, orders and merchant app writers). The old POS UI keeps working because sale and purchase signatures are unchanged; the only break is PATCH `stock` being ignored, so 3 follows quickly.
3. POS deploy (new form, dialog, stock tab, till warning).
4. Live test, then wiki update (`entities/blink-pos.md`).

## 9b. Refinements made while planning
- **Recording is a row trigger on `store_products.stock`** (`pos_stock_track`). Writers describe the change with transaction-local settings (`pos_stock_ctx(jsonb)`). A write without context (merchant app, PostgREST) is logged as `app_edit`, or `opening` on insert. No writer can bypass the history.
- **Restores use the movement history.** An increase carrying the same `ref` as an earlier decrease puts back exactly that decrease's batches. No `batches` column is added on sale or order lines.
- **`pos_sale_items` gets `uncosted_qty` and `unknown_cost_qty`;** `cost_known` is a generated column. Profit counts `cost_known` lines only.
- **`cost_total` on a movement is the known part;** completeness comes from the qty columns.
- **A batch with an unknown buy price can have it set once** (`pos_stock_batch_set_cost`). Sales that used it get their cost back-filled.
- Online orders may oversell (stock goes negative); the next arrival covers them.

## 10. Out of scope (later stages)
Stock counts / stocktake, reorder points and the suggested order list, expiry alerts list (stage B). Stock value / margin / dead-stock reports, transfers between stores, bulk price edit and markup rules, label printing, variants/IMEI (stage C). Batch-level backup/restore.
