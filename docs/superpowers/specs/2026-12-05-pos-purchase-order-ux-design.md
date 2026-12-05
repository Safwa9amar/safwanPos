# Blink POS — new purchase order: scan, search, Blink Library, received now

Status: approved 2026-12-05. Repos: `blink-server` (branch `feat/pos-po-ux`) and `safwanPos` (branch `feat/pos-po-ux`, off `feat/blink-pos`). Web POS only.

Mockup (approved): `safwanPos/.superpowers/brainstorm/90528-1796459946/content/purchase-order-v1.html` — read it; the POS must look and behave like it.

## Goal

Replace `/suppliers/new-purchase-order` (supplier select → dropdown product picker) with one fast screen:

- **Header card:** supplier combobox (searchable; shows what the shop owes, last order date, number of usual products; "＋ New supplier" opens the existing supplier sheet), expected delivery date, and a **Stock** switch: 📦 *Receive later* (today's behaviour: a pending order) / ✅ *Received now*.
- **Left — finder:** one always-focused search box ("Scan a barcode or type a product name…", `F2` focuses it, "Scanner ready" indicator). Tabs: All · My products · Blink Library · ⚠ Low stock. When the query is empty: "Usually from <supplier>" chips (+ "Add all N usual") and low-stock suggestions. Results show image, name, barcode, stock vs min (red pill when low), last cost from this supplier, a source pill (My product / Blink Library), and ＋ (store product) or "＋ Add to store" (library product).
- **Barcode scanner (keyboard wedge):** Enter on a query of 6–14 digits (Arabic-Indic digits folded) = a scan → `GET /pos/suppliers/purchase-lookup/{code}`:
  - `product` → add the line at once (beep via the existing sounds helper), qty 1 at the last cost from this supplier (else product cost); scanning the same code again → +1. Success toast "✓ <code> → <name> · now N in the order". Clear the box.
  - `library` → toast "Not in your store · found in Blink Library" + the library card with "＋ Add to store & order" (existing `POST /pos/catalog/library/{id}/add`, then add the line).
  - `none` → quick-create sheet with the barcode pre-filled: name, cost, till price (and unit) → existing product-create endpoint → add the line.
  Library add / create are owner+manager only (hide those buttons for other roles).
- **Right — order (sticky):** lines with qty stepper, cost per unit input (▲/▼ vs last cost from this supplier, or "same as last"), line total, remove ✕, "Stock X → Y"; library-added lines carry a "New · from Blink Library" pill. Footer: note, total, and when *Received now*: payment segmented control (Paid in full / Partly paid [amount] / On credit, default On credit) with "balance before → after"; primary button "Save order" or "Save & receive stock"; "Clear".
- Keyboard: F2 search, ↑/↓ choose result, Enter add, +/− qty of the last-touched line, Ctrl/⌘+S save. Hints row under the finder.
- Header action "📷 Scan an invoice instead" → opens the invoice-scan dialog with this supplier.
- Keep the per-supplier localStorage draft (inside try/catch), "Draft saved · HH:MM".
- After save: Receive later → supplier page (as today). Received now → supplier page + toast "Order received · stock updated".
- Fix: every string translated (en/fr/ar) — e.g. today's hardcoded "Select a supplier...", toast titles. RTL with logical classes only.

## Server (blink-server)

1. `GET /pos/suppliers/purchase-lookup/{code}?supplier_id=` (suppliers gate) →
   `{ kind: "product", product: PurchaseProduct } | { kind: "library", library: { id, name, name_ar, name_fr, barcode, brand, category, unit, image_url } } | { kind: "none", code }`.
   Store: reuse the `/catalog/products/barcode/{code}` logic (`pos_barcodes`, then `store_products.barcode`, `normalizeBarcodes`). Library: `matchLibrary` by barcode (`lib/library-match.ts`) — only when not already in the store.
2. `GET /pos/suppliers/purchase-products?q=&supplier_id=&source=all|mine|library|low&limit=` (suppliers gate) →
   `{ products: PurchaseProduct[], library: LibraryHit[] }` — store products via the POS search normalisation (`lib/pos-search.ts` / search-normalize, ranked), library via `searchLibrary` excluding products already in the store; `low` = stock < min_stock (min_stock not null), ordered by most short. `library` empty unless source is all/library and q has ≥ 2 chars.
3. `GET /pos/suppliers/{id}/usual-products?limit=30` → `{ products: (PurchaseProduct & { times: number; last_qty: number })[] }` — products on this supplier's purchase orders (received or not), most frequent then most recent.
   `PurchaseProduct = { id, title, image_url, barcode, stock, min_stock, sale_unit, cost_price, pos_price, last_cost_from_supplier: number|null, last_bought_at: string|null }` (last cost from `pos_purchase_order_items` of this supplier's orders, newest first; null without supplier_id).
4. `POST /pos/suppliers/purchase-orders` body gains `receive_now?: boolean` and `payment?: { mode: "full"|"partial"|"credit"; amount?: number }` (payment only with receive_now; partial needs 0 < amount ≤ total). With `receive_now`, one new SQL function **`pos_purchase_order_create_received`** (migration `20261205160000_pos_po_receive_now.sql`) creates the order, receives every line in full, and records the supplier payment, in ONE transaction, by calling the existing `pos_purchase_order_create`, `pos_purchase_order_receive`, `pos_supplier_payment_save` (same rules for stock, cost, price history, balance). Response unchanged (`{ purchase_order }`). Without `receive_now` nothing changes. Low-stock notifications/side-effects the receive route already triggers must still happen.
5. Tests (node:test, `src/lib/*.test.ts` style) for pure helpers (barcode intent, ranking, last-cost picking, payment validation); SQL checked on a scratch Postgres if available; typecheck; `npm run openapi` if that's the repo flow. Do NOT apply the migration to the cloud, do NOT push, do NOT release.

## POS (safwanPos)

- Rewrite `src/components/suppliers/new-purchase-order-client.tsx` into focused components under `src/components/purchase-order/` (header, finder, results, scan handling hook, order panel, line row, payment block, quick-create sheet). Server actions next to the existing suppliers actions; types in `src/lib/blink/types/suppliers.ts` (or a new file).
- Pure helpers + vitest tests: barcode intent detection, add/merge line logic (+1 on rescan), totals, payment validation, cost trend, keyboard reducer if any.
- i18n keys in all three locales; run the repo's i18n parity test; `rtl-classes.test.ts` must pass.
- `npx tsc --noEmit`, `npx vitest run`, `npm run lint` (0 errors), `npm run build`.
- Commit in logical commits ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Do NOT push or deploy.
