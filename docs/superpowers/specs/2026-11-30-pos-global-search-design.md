# Blink POS: deep global search (approved 2026-11-30)

**Model:** the Blink dashboard's ⌘K palette (`~/blink-dashboard/src/features/search/**`, `src/lib/shell/{actions,search-types}.ts`), made deeper and smarter for a store.
**Replaces:** the POS "Find a page" palette (`src/components/shell/nav-search.tsx`, page-only today).

## UX
- **Opening:** ⌘K / Ctrl+K anywhere, the sidebar "Find a page…" pill (renamed "Search…"), and a search icon in the mobile header.
- **Empty query:** shows **Recent** (the last 5 opened pages and records, kept in localStorage with try/catch) and **Quick actions**.
- **While typing**, sections appear in this order (empty ones hidden):
  1. **Top hit**, when an intent matched exactly (barcode, phone or `#ref`)
  2. **Actions**
  3. **Pages**
  4. record groups: Products, Packs, Customers, Sales, Online orders, Repairs, Suppliers, Purchase orders, Expenses
- **Keyboard:** ↑↓ moves, Enter runs the primary action, ⌘/Ctrl+Enter runs the secondary action, → or Tab opens the peek, Esc closes. Mouse and touch work equally.
- **Each record row** shows an icon, title, subtitle (key facts), a status chip, and small action buttons.
- **Peek panel** (dashboard `RecordPeek` style): a right-side pane, or left in RTL. It shows the record's key fields, its quick actions and **Open**. It loads from `GET /pos/search/peek` and closes with Esc or ←.
- **Actions** are role-filtered and use the same role lists as `src/lib/nav-model.ts` / `src/middleware.ts`:

  | Action | Goes to |
  |---|---|
  | New sale | `/pos` |
  | Add product | `/inventory?new=1` |
  | New customer | `/customers?new=1` |
  | New repair | `/repairs?new=1` |
  | New purchase order | `/suppliers/new-purchase-order` |
  | Create pack | `/packs?new=1` |
  | Add expense | `/expenses?new=1` |
  | Create store | `/stores/new` (owner) |
  | Lock till | lock action |
  | Switch store | owner with more than one store |

  The target pages may not read `?new=1` yet. Where a page has a create dialog, make it open on `?new=1` with a minimal additive change. Otherwise just navigate.
- **Quick actions per record kind:**

  | Kind | Primary (Enter) | Secondary (⌘/Ctrl+Enter) |
  |---|---|---|
  | product | open in inventory | add to till: `/pos?add=<product_id>`; the till adds it once on load, minimal additive change in the till client |
  | pack | open in packs | add to till: `/pos?pack=<id>` |
  | customer | open customer | record payment: `/customers/<id>?pay=1` |
  | sale | open in sales history | reprint |
  | order | open in orders | none |
  | repair | open job | none |
  | supplier | open | none |
  | purchase order | open | none |
  | expense | open | none |

  Use the real routes that exist in `src/app/**`.
- **Navigation:** everything that navigates calls `startNavigationProgress()`.

## Smart matching (both sides)
- **Normalization:** `normalizeSearch(s)`:
  - Unicode NFD, then strip Latin combining marks; lowercase
  - Arabic: strip tashkeel (U+064B–U+0652, U+0670), tatweel U+0640; أ/إ/آ/ٱ → ا, ة → ه, ى → ي, ؤ → و, ئ → ي
  - Arabic-Indic (٠-٩) and Persian (۰-۹) digits → 0-9
  - collapse whitespace

  Put the pure function in `blink-server/src/lib/search-normalize.ts` and an identical copy in `safwanPos/src/lib/search-normalize.ts`, both unit-tested with the same cases.
- **Intents**, decided on the server from the normalized query:
  - `barcode`: 8–14 digits → exact `pos_barcodes.code` / `store_products.barcode` match, which becomes the top hit
  - `phone`: an Algerian mobile (`0[5-7]` + 8 digits, or +213/213 forms) → `pos_customers.phone_key` (last 9 digits), which becomes the top hit
  - `ref`: `#123` or digits with a prefix → receipt_no, order reference, repair ticket number
  - `prefix filter`: `p:` products, `k:` packs, `c:` customers, `s:` sales, `o:` orders, `r:` repairs, `f:` suppliers/POs, `e:` expenses, which limits the search to that group
- **Ranking within a group:** exact > starts-with > word-starts-with > contains > fuzzy. Return at most 5 hits per group, or 12 when filtered.
- **Typo tolerance:**
  - **When:** for products, packs, customers and suppliers, if the `ilike` pass finds fewer than 3 hits and the query has at least 3 characters.
  - **How:** score a capped candidate set (the store's rows, at most 3000, with a 60s in-memory cache per store and kind) with trigram similarity computed in TS. Keep matches at or above 0.35.
  - **Display:** mark these hits `fuzzy: true` so the UI can show a muted "close match" hint.
- **Roles:** cashiers never see cost or margin fields. Repairs require a repair-capable role (owner, manager, repair). Packs and purchase-order details need owner or manager where the pages do. Hidden kinds are simply absent.

## Server (blink-server, tag `pos`, folder `src/routes/pos/search/`)
- **`GET /pos/search?q=&kinds=`** (any till role; `kinds` is an optional CSV) returns:
  ```
  { q, intent: "barcode"|"phone"|"ref"|"text", top: Hit|null,
    groups: [{ kind, hits: Hit[] }] }
  Hit = { kind, id, title, subtitle, ref?, status?, amount?, image?, fuzzy?, href, actions: string[] }
  ```
  `kind` is one of: `product | pack | customer | sale | order | repair | supplier | purchase_order | expense`. `href` is the POS route to open. `actions` lists the available secondary action ids (`add_to_till`, `record_payment`, `reprint`).
- **`GET /pos/search/peek?kind=&id=`** returns `{ kind, id, title, image?, fields: [{ label_key, value, type: "text"|"money"|"date"|"status"|"phone"|"qty" }], href, actions }`. `label_key` is an i18n key in the POS `search` namespace.
- **Implementation:**
  - Queries run in parallel with `Promise.all`, all filtered by `store_id = getPos(c).storeId`. Online orders filter by `orders.store_id`.
  - `q` is capped at 100 characters.
  - PostgREST `or()` filters are built from escaped values only; put a pure helper in `src/lib/pos-search.ts`.
  - Pure ranking, intents and trigram scoring go in `src/lib/pos-search.ts`, with `src/lib/pos-search.test.ts`.
- **Checks:** `npm run typecheck`, `npm test`. No migration unless an index is clearly needed. If one is, write `supabase/migrations/20261130120000_pos_search.sql` and say so; it must be applied by the user.

## POS (safwanPos)
- **Files:**
  - `src/components/search/*`: palette, peek, row, intent badge
  - `src/app/search/actions.ts`: `searchAll(q)` and `peek(kind, id)` through `blinkFetch`, returning `null` on failure
  - `src/lib/blink/types/search.ts`
  - `src/lib/search-normalize.ts` and `src/lib/search-recent.ts`
- **Debounce:** wait 200 ms before calling the server. Drop stale responses. Pages and actions filter client-side instantly with the same normalizer.
- **Mounting:** mounted from the shell, with a minimal edit to `src/components/shell/nav-search.tsx` or its replacement and to `main-layout.tsx` for the mobile header icon.
- **i18n:** a new `search` namespace in en, fr and ar, registered in `src/lib/i18n.ts`. It holds the group titles, field labels, action names, hints ("close match", prefix help) and the empty states.
- **Design:** Blink tokens, 16px radius, pill chips, logical RTL classes, lucide icons, DZD via `src/lib/money.ts`.
- **Checks:** `npx tsc --noEmit`, `npx vitest run` (normalizer, recent store, client filter, keyboard model), `npm run lint` with no new errors.
