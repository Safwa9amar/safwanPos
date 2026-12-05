# Blink POS — scan a supplier invoice into a purchase

Status: approved 2026-12-05. Repos: `blink-server` (branch `feat/pos-invoice-scan`) and `safwanPos` (branch `feat/pos-invoice-scan`, off `feat/blink-pos`). Web POS only — the mobile app is not touched.

Mockups: `safwanPos/.superpowers/brainstorm/49908-1796452946/content/invoice-scan-flow-v2.html` (flow + review screen) and `architecture.html`.

## Goal

A merchant photographs (or uploads, or sends from their phone) a supplier's invoice — printed or **handwritten**, French or Arabic, amounts in DA — and gets a purchase pre-filled: supplier, invoice no./date, every line with quantity and unit cost, each line matched to a store product. The merchant only checks what is flagged, picks **supplier purchase** or **direct purchase**, and saves. Stock, cost prices, price history and the supplier balance update in one transaction.

## Decisions (user)

- The merchant chooses **supplier purchase** (received purchase order, adds to the supplier balance, payment full / partial / credit) or **direct purchase** (paid, no balance). Default: supplier when the invoice's supplier matches an existing `pos_suppliers` row, otherwise direct, with a "Save as supplier" option.
- Reading is **hybrid**: Google Cloud Vision `DOCUMENT_TEXT_DETECTION` gives words + boxes; a vision LLM gets the photo **and** the numbered OCR words, returns structured JSON whose fields reference word ids. The LLM reads handwriting from the image; word ids give exact boxes and a cross-check.
- OCR engine: **Google Cloud Vision** (API key, `GOOGLE_VISION_API_KEY`).
- Capture: upload / camera **and** "send from phone" via QR code.

## Defaults (chosen, not asked)

- Who: **owner + manager** (`requirePosRole("manager")`; owner always passes). Cashiers and repair staff can't scan (cost prices change).
- Cost price includes TVA by default (TTC — most small shops are on IFU and can't reclaim TVA). Per-scan toggle HT/TTC; the last choice is remembered per device (localStorage `blink-pos:invoice-scan-cost-basis`).
- Throttle: 60 scans per store per hour (in-memory like the repair scan).
- Unsaved scans older than 7 days are deleted (with their files) lazily when a store creates a new scan.
- Limits: 1–5 pages; each page a JPEG/PNG/WebP data URL ≤ 3 MB decoded. The browser compresses photos to ≤ 2000 px long side, JPEG q≈0.85. PDFs are rasterised in the browser (pdfjs-dist), max 5 pages.
- If `GOOGLE_VISION_API_KEY` is not set, the scan still works **AI-only** (no word ids → no boxes, no OCR cross-check). If the AI provider can't read images → 501 `ai_unavailable` (same as the repair scan).

## Flow

1. **Capture (POS).** Entry points: Purchases page header ("Scan invoice"), a supplier's detail page (supplier pre-selected), ⌘K action. Dialog tabs: Upload (drag/drop, multi-file, PDF), Camera (`<input type="file" accept="image/*" capture="environment">`), Phone (QR).
2. **Upload.** `POST /pos/invoice-scans` → server stores pages in private bucket `pos-invoices` (`<store_id>/<scan_id>/<n>.jpg`), runs the pipeline synchronously (~5–15 s), returns the scan.
3. **Read.** (a) `ocr.ts`: Vision `images:annotate` per page → words `{id, page, text, box}` (box normalised 0..1). (b) `extract.ts`: LLM (provider from `getAiConfig`/`buildProvider` like the repair scan; model `POS_INVOICE_SCAN_MODEL` || `google/gemini-2.5-flash` on OpenRouter) with images + a compact numbered word list → JSON (shape below). (c) `reconcile.ts` (pure, unit-tested): boxes from word ids; OCR-vs-AI digit disagreement → flag; qty × unit = line total (± 1 DA) else flag; Σ lines vs total HT/TTC; pack size ("PK×6", "CRT 12", "x24", "علبة 6") → `unit_quantity = quantity × pack`, `unit_cost = unit_price / pack`.
4. **Match** (`match.ts`, server only — the catalog is never sent to the AI). Supplier: `tax_id` (NIF digits) → phone (normalised) → normalised name (search-normalize). Product per line: (1) `pos_supplier_aliases` for this supplier/vendor + normalised raw name, (2) barcode in the line → `pos_barcodes` / `store_products.barcode`, (3) store product search (same normalisation/trigram approach as `lib/pos-search.ts`), (4) Blink Library (`searchLibrary` / `matchLibrary` in `lib/library-match.ts`). Status: `matched` (alias, barcode, or top score ≥ 0.8 and a clear lead), `check` (candidates but unsure), `new` (nothing in store; library hit if any).
5. **Review (POS)** — `/purchases/scan/[id]`, layout as the mockup: photo viewer left (zoom, page switch, hover highlight via boxes), right: Save-as switch, supplier/vendor, invoice no./date, checks, lines table (edit qty/cost, pick candidate, search any product, add from library / create new, remove line, add a missed line), cost HT/TTC, "update cost price" (default on), payment (supplier only), total, Save. Save disabled while any line is `check` / flagged-unconfirmed or has no product.
6. **Save.** `POST /pos/invoice-scans/{id}/save` — products to create are created first (library add follows the existing price-review rule: `libraryAddPriceColumns`, till `pos_price` set from the merchant's input if given); then **one SQL function `pos_save_invoice_scan`** in a single transaction: creates a `received` purchase order (items `received_quantity = quantity`) or a direct purchase, stock-in, cost price + `pos_purchase_price_history`, supplier balance + optional `pos_supplier_payments` row, invoice fields, alias upserts, marks the scan `saved`. If the SQL call fails, products created in this request are deleted (compensation).
7. **Done.** Summary + "Print shelf labels" (existing label printing) + "View purchase".

## Data model (migration `20261205120000_pos_invoice_scans.sql`, NOT applied to cloud)

- `pos_invoice_scans`: `id`, `store_id` → stores, `status` text check in (`ready`,`failed`,`saved`,`discarded`), `source` (`upload`,`camera`,`phone`), `page_paths text[]`, `page_sizes jsonb`, `ocr jsonb` (words), `result jsonb` (the scan payload below, minus signed URLs), `error text`, `model text`, `saved_kind text`, `purchase_order_id` → pos_purchase_orders ON DELETE SET NULL, `direct_purchase_id` → pos_direct_purchases ON DELETE SET NULL, `staff_id`, `actor_user_id`, `created_at`, `updated_at`. Index `(store_id, created_at desc)`.
- `pos_scan_links`: `id`, `store_id`, `token_hash text unique` (sha256 of a 32-byte random token), `expires_at` (now + 10 min), `scan_id` → pos_invoice_scans, `used_at`, `staff_id`, `actor_user_id`, `created_at`.
- `pos_supplier_aliases`: `id`, `store_id`, `supplier_id` → pos_suppliers ON DELETE CASCADE (nullable), `vendor_key text` (normalised vendor name for direct purchases; '' when supplier_id set), `raw_key text` (normalised raw line name), `product_id` → store_products ON DELETE CASCADE, `pack_size numeric(12,3) default 1`, `hits int default 1`, timestamps. Unique `(store_id, coalesce(supplier_id::text, ''), vendor_key, raw_key)`.
- New columns on `pos_purchase_orders` and `pos_direct_purchases`: `invoice_number text`, `invoice_date date`, `scan_id uuid` → pos_invoice_scans ON DELETE SET NULL. Index `(store_id, invoice_number)`.
- RLS on, no policies (service role only), like every `pos_*` table. Private storage bucket `pos-invoices` (created by the migration).

## API (all under `/pos/invoice-scans`, POS bearer, `requirePosRole("manager")` unless noted)

```
POST   /                     { pages: string[1..5] (data URLs), source: "upload"|"camera" }  → 201 { scan }
GET    /{id}                 → { scan }        (fresh signed page URLs, 10 min)
POST   /{id}/discard         → { success: true }
POST   /{id}/save            SaveBody          → 201 { result: SaveResult }
POST   /links                → 201 { token, url, expires_at }   url = POS_PUBLIC_URL + "/scan/" + token
GET    /links/{token}        → { status: "waiting"|"ready"|"failed"|"expired", scan_id: string|null }
-- public (no bearer; added to the PUBLIC check in routes/pos/index.ts as a prefix match):
GET    /phone/{token}        → { valid: boolean, store_name: string|null, expires_at: string|null }
POST   /phone/{token}        { pages: string[1..5] } → 201 { success: true }   (single use; runs the pipeline; sets link.scan_id; 410 when expired/used)
```

Errors: 400 bad input, 404 not found / other store, 409 `duplicate_invoice` (body has `duplicate: {kind, id, invoice_number, date}`), 409 `scan_not_ready` (save on non-`ready`), 410 `link_expired`, 429 throttle, 501 `ai_unavailable`, 502 `ocr_failed` / `ai_failed` (scan row kept with `status: failed`).

### Scan payload

```ts
type Box = { page: number; x: number; y: number; w: number; h: number } // 0..1, page 0-based
type InvoiceScan = {
  id: string; status: "ready"|"failed"|"saved"|"discarded"; error: string|null;
  source: "upload"|"camera"|"phone"; created_at: string;
  pages: { url: string; width: number; height: number }[];
  ocr_used: boolean;                       // false = AI-only (no Vision key)
  kind_suggestion: "supplier"|"direct";
  header: {
    supplier_name: string|null; supplier_tax_id: string|null; supplier_rc: string|null; supplier_phone: string|null;
    invoice_number: string|null; invoice_date: string|null /* YYYY-MM-DD */;
    total_ht: number|null; total_tva: number|null; total_ttc: number|null; tva_rate: number|null; amount_paid: number|null;
    boxes: Partial<Record<"supplier"|"invoice_number"|"invoice_date"|"totals", Box>>;
  };
  supplier_match: { supplier_id: string; name: string; phone: string|null; balance: number; by: "tax_id"|"phone"|"name" } | null;
  checks: { lines_total: number; lines_match_total: boolean|null; duplicate: { kind: "supplier"|"direct"; id: string; invoice_number: string; date: string } | null };
  lines: {
    id: string;                            // "l1", "l2"…
    raw_name: string; quantity: number|null; unit_price: number|null; line_total: number|null;
    pack_size: number;                     // 1 when none
    unit_quantity: number|null; unit_cost: number|null;
    box: Box|null;
    flags: ("qty_unsure"|"price_unsure"|"total_mismatch"|"unreadable")[];
    match: {
      status: "matched"|"check"|"new";
      by: "alias"|"barcode"|"search"|null;
      product: { id: string; title: string; image_url: string|null; stock: number; cost_price: number|null; pos_price: number|null; sale_unit: string|null } | null;
      candidates: { id: string; title: string; image_url: string|null; score: number }[];   // up to 3
      library: { id: string; title: string; image_url: string|null } | null;
    };
  }[];
}
```

### Save body / result

```ts
type SaveBody = {
  kind: "supplier"|"direct";
  supplier_id?: string;                                          // kind=supplier, existing
  new_supplier?: { name: string; phone: string; tax_id?: string|null };  // kind=supplier, create one
  vendor_name?: string|null;                                     // kind=direct
  invoice_number?: string|null; invoice_date?: string|null;      // YYYY-MM-DD
  payment?: { mode: "full"|"partial"|"credit"; amount?: number };// kind=supplier; partial needs amount
  force_duplicate?: boolean;
  lines: {                                                       // 1..300
    line_id?: string|null;                                       // scan line id; null for lines the merchant added
    raw_name?: string|null; pack_size?: number;                  // for the alias memory
    product: { type: "existing"; product_id: string }
           | { type: "library"; library_id: string; pos_price?: number|null }
           | { type: "new"; title: string; pos_price?: number|null };
    quantity: number;   // in sale units (after pack conversion), > 0
    cost_price: number; // per sale unit, ≥ 0, already HT or TTC as chosen
    update_cost: boolean;
  }[];
}
type SaveResult = {
  kind: "supplier"|"direct"; purchase_id: string; invoice_number: string|null;
  products_restocked: number; units_received: number; products_created: number; cost_updates: number;
  supplier: { id: string; name: string; balance: number } | null;
}
```

## POS (safwanPos)

- Server actions in `src/app/purchases/scan/actions.ts` calling blink-server through `blinkFetch`; types in `src/lib/blink/types/invoice-scan.ts`. Long-running action: the page/route exporting it sets `export const maxDuration = 60`.
- Components in `src/components/invoice-scan/` (dialog, phone QR panel, review page client, photo viewer, lines table, line product picker, payment block, done panel).
- Routes: `/purchases/scan/[id]` (review), `/scan/[token]` (public phone page — add to the unauthenticated paths in `src/middleware.ts`; it posts through a server action / route handler with no POS session).
- Phone tab polls `GET /links/{token}` every 2 s (stops after expiry/unmount), then routes to the review page.
- i18n: new namespace `invoice-scan` in `src/locales/{en,fr,ar}/` (all three). RTL: logical Tailwind classes only (`rtl-classes.test.ts`). Numbers via existing money helpers.
- New dependency: `pdfjs-dist` (PDF → page images in the browser).

## Testing

- Server (vitest): `reconcile.ts` (boxes, flags, pack parsing, totals), `match.ts` scoring/normalisation pure parts, `ocr.ts` response mapping (fixture of a Vision response), save-body validation, route guards (role, store scoping, public phone route). SQL function tested with psql on a scratch DB where possible.
- POS (vitest): pure helpers (pack/units math, save-disabled rules, building the save body), i18n key parity.
- Manual: printed facture, handwritten bon, multi-page PDF, phone QR, duplicate invoice, AI-only mode.

## Deploy (not part of the build; needs the user)

Apply the migration, set `GOOGLE_VISION_API_KEY` (restricted to the Vision API) on Render, release blink-server, deploy POS to Vercel project `blink-pos`.
