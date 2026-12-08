# Blink POS — offline mode and sync (design, 2026-12-05)

Status: **approved by the user 2026-12-05.** Nothing is built. Stage 0 plan:
`docs/superpowers/plans/2026-12-05-pos-offline-stage-0-foundations.md`. Repos: `~/safwanPos` (POS web app) and `~/blink-server`.
The mobile app (`~/blink`) is not changed.

## 1. Goal

A shop keeps working when the internet drops. Everything done offline is saved on the till, sent to
Blink when the connection returns, and the till always shows what is waiting, what is syncing and what
needs the owner's attention.

Decisions (user, 2026-12-05):

| Question | Decision |
|---|---|
| What works offline | **The whole POS**, not only the till |
| Offline limit | **Warning at 12 h, new records blocked at 72 h** until the till syncs |
| Alerts outside the till | **Blink app notification, POS header bell, SMS to the owner** |
| Devices | **Windows PC, Chrome/Edge, installed as an app (PWA)** |

## 2. Why nothing works offline today

- Every page is rendered on the server (Next.js on Vercel), and every read and write is a server action
  that calls blink-server with an httpOnly cookie. The browser never holds data or talks to the API.
- There is no service worker. `src/app/manifest.ts` exists, so the POS is installable, but an installed
  POS still shows a blank error page without internet.
- A sale sends only product ids and quantities; blink-server reads the prices inside `pos_complete_sale`.
  Offline, the customer has already paid a price the server never saw.
- Receipt numbers, staff PIN unlock and the till lock are all server-side.
- No write endpoint except Flexy takes an idempotency key, so a retry after a lost reply can save a
  sale twice.

Two things already help: the till may oversell (stock goes negative and is covered by the next arrival,
inventory stage A), so an offline sale never has to be refused for stock; and every stock change is
logged in `pos_stock_movements`.

## 3. Approaches considered

**A. Local copy + operation queue (chosen).** The till keeps a copy of the store's data in the browser
database (IndexedDB) and reads from it. Every change is saved as an *operation* ("sale", "customer paid
500", "received 12 units") in a queue and applied to the local copy at once. The queue is replayed to
blink-server in order; the server's existing SQL functions stay the only place where stock and balances
change.

**B. Row-level sync engine (PowerSync, ElectricSQL, RxDB replication).** Rejected. The `pos_*` tables
are service-role only, and the business rules live in SQL functions (batches, FEFO, balances, credit
limits). Syncing rows would bypass those rules or force us to rewrite them in the browser.

**C. Desktop app with a local server (Electron/Tauri + SQLite).** Rejected for now. Most robust, but it
means an installer, auto-update and a second copy of every business rule. The PWA covers the chosen
device (Windows + Chrome/Edge), and approach A can be moved inside a desktop shell later unchanged.

## 4. Architecture

```
 Browser (installed PWA)                      Vercel (Next.js)            blink-server
 ┌───────────────────────────────────┐
 │ Screens ── read ──► Local DB      │
 │    │                 ▲   ▲        │
 │    └─ write ► Outbox ┘   │        │        /sync-api/push   ───►  POST /pos/sync/push
 │               │          │        │        /sync-api/pull   ───►  GET  /pos/sync/pull
 │          Sync engine ────┴────────┼──────► /sync-api/beat   ───►  POST /pos/sync/heartbeat
 │ Service worker: app shell, images │        (same-origin, cookie → bearer)
 └───────────────────────────────────┘
```

### 4.1 App shell (service worker)
- Serwist (`@serwist/next`) builds the service worker. It caches the JS/CSS/fonts, the logo, sounds, and
  the page shells of every offline-capable route. Product images are cached as they are seen (cap 150 MB,
  oldest first).
- Offline-capable pages become **thin**: the server component only checks the session and renders the
  client component; the data comes from the local DB. That makes the page output the same for every
  visit, so it can be cached.
- Detail pages (`/customers/[id]`, …) read the id from the URL on the client; the service worker answers
  any `/customers/*` navigation with the one cached shell.
- A page that is not offline-capable shows a **"Needs internet"** screen offline, with a link back to the till.
- This is the riskiest part (Next.js App Router has no first-class offline story). **Stage 0 starts with a
  two-day spike** proving: cold start offline, client navigation offline, a dynamic route offline, and a
  new deployment replacing the cache without losing the queue.

### 4.2 Local DB (IndexedDB via Dexie)
One database per `store_id`. Tables mirror what the screens need, in the camelCase view models the
components already use:

`products` (+ barcodes, batch summary), `categories`, `packs`, `customers`, `customerPayments`, `sales`
(+ items, last 90 days), `suppliers`, `supplierPayments`, `purchaseOrders`, `directPurchases`,
`expenses`, `expenseCategories`, `income`, `incomeCategories`, `staff`, `settings`, plus the internal
`outbox`, `syncState`, `issues`.

`navigator.storage.persist()` is requested at install so Chrome/Edge do not evict the data.

### 4.3 Outbox (operation queue)
Every write on a converted screen, **online or offline**, goes through one function:

```ts
enqueue({ kind: "sale.create", payload, occurredAt })   // returns at once
```

It (1) stores the operation with a client UUID `op_id` and a per-device sequence number, and (2) applies
it to the local DB in the same IndexedDB transaction, so the screen updates immediately. Online, the
sync engine sends it within a second, so there is one write path, not two.

New rows get **client-generated UUIDs** (customer, sale, expense…), so a customer created offline can
be used by a sale made five minutes later.

### 4.4 Sync engine
- **Push.** Sends pending operations in sequence order, 50 per request, to `/sync-api/push`. Each
  operation ends as `applied`, `duplicate` (already received: safe), `review` (applied, but flagged) or
  `rejected` (not applied; goes to the review list with the reason). A network error retries with
  backoff (2 s → 5 min); nothing is ever dropped.
- **Pull.** After a push, asks `/sync-api/pull?cursor=` for rows changed since the cursor (and deleted
  ids), and overwrites the local copy. The server is the truth: once an operation is applied, the pulled
  rows replace the local guess.
- **Triggers.** On start, on the browser `online` event, every 30 s while there is something pending,
  every 2 min otherwise (this is also the heartbeat), and from the "Sync now" button.
- **Connectivity** is decided by the heartbeat reaching blink-server, not by `navigator.onLine` (which is
  true on a Wi-Fi with no internet).
- Only one tab syncs (Web Locks API), so two POS windows never send the same queue twice.

### 4.5 Server (blink-server)
New folder `src/routes/pos/sync/`:

- `POST /pos/sync/push { device_id, device_now, ops:[{ op_id, seq, kind, occurred_at, staff_id, payload }] }`
  — runs each operation in its own transaction through the **same internal handler as the online
  endpoint**, records it in `pos_sync_ops`, returns one result per operation. A known `op_id` returns its
  stored result.
- `GET /pos/sync/pull?cursor=&tables=` — changed rows per table since the cursor + tombstones; paged.
  The first call is the full snapshot. Cashier tokens never receive cost fields.
- `POST /pos/sync/heartbeat { device_id, pending, oldest_pending_at, app_version }` → server time,
  current limits, and whether the device is still allowed.
- `GET|PATCH /pos/sync/devices` — the owner names tills ("Counter 1") or retires one.
- `GET /pos/sync/issues`, `POST /pos/sync/issues/{id}/resolve` — the review list.
- `POST /cron/pos-offline-check` — alerts (§9).
- The three till endpoints (`push`, `pull`, `heartbeat`) also answer while the till is locked on the PIN screen,
  so a locked till keeps sending its queue.

Migration `pos_offline_sync`:

- `pos_devices(id, store_id, name, code text, last_seen_at, last_sync_at, pending_count, oldest_pending_at,
  closed_cleanly bool, alert_state, retired_at)` — `code` is a short per-store number (`1`, `2`…).
- `pos_sync_ops(op_id uuid pk, store_id, device_id, seq, kind, occurred_at, received_at, status, result jsonb,
  staff_id, actor_user_id)`.
- `pos_sync_issues(id, store_id, device_id, op_id, kind, severity, details jsonb, resolved_at, resolved_by)`.
- `pos_tombstones(store_id, table_name, row_id, deleted_at)` filled by delete triggers on the synced
  tables (including `store_products`, which the merchant app can delete).
- `pos_sales` += `client_id uuid` (unique per store), `device_id`, `sold_offline bool`, `synced_at`.
  The same `client_id` + `device_id` columns on the other tables created offline.
- `pos_complete_sale` gains `p_client_id`, `p_occurred_at`, `p_receipt_no`, `p_charged` (prices the till
  charged) — see §5.

### 4.6 Why a bridge on Vercel
The POS token is an httpOnly cookie, on purpose. The three `/sync-api/*` route handlers (outside `/api`, so `middleware.ts` refreshes the token for them) read the cookie
and forward to blink-server, so the token never becomes readable by page scripts and the existing
silent refresh in `middleware.ts` keeps working.

## 5. What happens at sync (rules)

Principle: **something that happened in the shop is a fact.** The server records facts and flags
surprises; it only refuses an operation that cannot be recorded at all.

| Offline operation | At sync |
|---|---|
| Sale | Always recorded, at the prices the till charged and the time it happened. Stock goes through the normal batch logic (oversell allowed). Flagged for review when: a price differs from the catalog price at that time, a product was deleted (the line keeps its title), the customer's credit limit is exceeded, or the sale is older than 72 h. |
| Sale made while online | Unchanged: the server reads the prices, as today. Only sales marked offline carry charged prices. |
| Sale cancelled / refunded | Applied after its sale (same queue order). |
| Customer debt payment, supplier payment | Always recorded. A balance below zero is flagged. |
| Expense, income | Always recorded. |
| Stock received (direct purchase, purchase order received) | Always recorded as a new batch dated when it happened. |
| Stock adjustment | Sent as a **difference** (+3, −1), never as "set to 12", so two tills cannot overwrite each other. A stock *count* is online-only in this version. |
| Edit of a product, customer, supplier, category, setting | Field by field. If nobody changed that field on the server since the till last saw it, the edit is applied. If someone did, the server value stays and the offline value goes to the review list ("keep mine / keep theirs"). The online price keeps Blink's price review. |
| New customer, supplier, product, category | Created with the till's id. A duplicate (same phone, same barcode, same name) is merged into the existing row and later operations are pointed at it; reported as info. |
| Delete | Applied only if the row was not changed on the server since; otherwise skipped and listed. |
| Depends on a rejected operation | Rejected with it and listed together. |

**Order.** One device's operations are applied strictly in its own order. Different devices are applied
as they arrive.

**Clock.** Each push carries the device's current time. The server corrects every `occurred_at` by the
difference from its own clock, so a till with a wrong date does not put sales on the wrong day.

**Trust.** A cashier could fake "offline" to charge a lower price. The price difference is always flagged,
with who and when, in the owner's review list.

## 6. Identity while offline

- **Device.** First sync registers the device and gives it a code (`1`, `2`…). The owner can rename it.
- **Receipt numbers.** Offline receipts are numbered on the device: `<code>-<counter>`, e.g. `2-000481`.
  The number printed on the paper is the number stored on the server; it never changes after sync.
  Online receipts keep today's server numbers.
- **Staff PIN.** Shift changes happen during a 72 h outage, so unlock must work offline. The pull
  includes, for each staff member, a PIN verifier (PBKDF2, per-device salt, issued by the server). The
  lock screen checks it locally, with 5 tries then a 5-minute wait. Each operation carries the `staff_id`
  that was unlocked. The owner's PIN works the same way. **Trade-off:** a 4–6 digit PIN verifier stored
  on the device can be brute-forced by someone with full access to the PC. Accepted, because the PC is
  the owner's and the PIN protects a role, not money in a bank; a staff PIN changed online stops working
  offline at the next sync.
- **Session.** The local copy records who is signed in and until when (the 30-day refresh). On
  reconnect the middleware refreshes as today. If the session was revoked, the till shows the login
  page; the queue stays on the device and resumes after sign-in to the same store.
- **Sign-out / store switch** is refused while the queue is not empty ("Sync first, or download the
  rescue file").

## 7. How long a till can work offline

Technical ceilings: the sign-in lasts 30 days; storage is not a limit (10 000 sales ≈ 20 MB); an installed
PWA on Chrome/Edge keeps its data. The real limits are business ones: prices and stock go stale, online
orders are not seen, and unsynced sales exist only on one PC.

"Offline age" = time since the till last completed a sync. The clock used is the larger of the PC clock
and the last time seen, so setting the PC date back does not reset it.

| Offline age | State | What the till shows |
|---|---|---|
| 0 | Synced | Green dot, "Synced". |
| < 12 h | Offline | Amber pill "Offline · 14 waiting". One toast when it starts. Everything works. |
| ≥ 12 h | Warning | Persistent amber banner: "Offline for 13 h. 212 records are saved only on this PC. Connect to the internet." Shown again at each unlock. |
| ≥ 60 h | Last warning | Red banner with countdown: "Selling stops in 11 h 20 min unless this till syncs." |
| ≥ 72 h | Blocked | No new sale or record. Everything stays readable; receipts can be reprinted. Screen offers "Try to sync" and "Download rescue file". One successful sync unblocks it. |

Also a warning at 500 waiting operations, whatever the age. The limits come from the server
(`POS_OFFLINE_WARN_H=12`, `POS_OFFLINE_BLOCK_H=72`) in the heartbeat reply, so they can change without
a POS release.

**Rescue file.** Sync centre → "Download rescue file": the waiting operations as one JSON file. The owner
uploads it from any connected POS (`/settings/sync`). Because every operation has its `op_id`, uploading
it twice, or after the till synced by itself, changes nothing.

## 8. What the cashier and owner see

- **Status pill in the header** (every page): `Synced` · `Offline · N waiting` · `Syncing 12 of 48` (with a
  thin progress bar under the header) · `3 to review` · `Sync problem`. Click opens the sync centre.
- **Toasts** for changes only: "You are offline. Sales are saved on this PC." / "Back online. Syncing 48
  records…" / "All synced." / "Synced. 3 records need your review."
- **Banners** for the 12 h, 60 h and 72 h states (§7).
- **Offline marks.** Receipts made offline print normally. In sales history an unsynced sale has a small
  "waiting" cloud icon until it is applied.
- **Sync centre** (`/settings/sync`, a sheet from the pill): last sync time, this device's name, the queue
  (kind, time, staff, state), "Sync now", "Download rescue file", and the owner's device list.
- **Review list** (owner/manager): one card per flagged or rejected operation, in plain words ("Sold at
  450 Da, catalog price was 480 Da — Counter 2, Amine, Tue 14:02"), with the actions that apply
  (Accept, Keep mine / Keep theirs, Open sale). A counter in the sidebar via `GET /pos/nav`.
- **Needs-internet screen** on online-only pages.
- All texts in en / fr / ar.

## 9. Alerts outside the till

The server cannot see an offline till; it can only see that a till went quiet. Each heartbeat marks the
device seen; closing the POS window sends a "closed" beacon. A till is **presumed offline** when it went
quiet without that beacon, or when its last heartbeat reported waiting records.

`POST /cron/pos-offline-check` (every 15 min) and the push handler raise:

| Event | Blink app notification | POS bell (other devices) | SMS |
|---|---|---|---|
| Till presumed offline ≥ 12 h | yes | yes | no |
| Till presumed offline ≥ 60 h ("stops selling in 12 h") | yes | yes | **yes** |
| Till reached 72 h (blocked) | yes | yes | **yes** |
| Sync finished ("Counter 2 synced 143 records") | only if anything needs review | yes | no |
| Records need review | yes | yes | no |

Notifications use the existing merchant feed (`notifications` + push, `payload.kind: "pos_offline" |
"pos_sync_review"`), so the app needs no change. SMS uses `src/lib/notification-sms.ts` behind
`sms-gate.ts`, at most two per device per outage, in the owner's language.

## 10. What stays online-only

By nature: sign-in and sign-up, online orders and riders, Blink Cash payments, Flexy, invoice scan and AI
reports, Blink Library, strategy, pricing review, photo upload, backup/restore, store wizard, staff
management, switching store, stock counts, zakat saving, global search across history older than 90 days.
Offline, these show the needs-internet screen.

Stats and reports offline show the last synced figures with "as of <time>", plus today's totals computed
from the local sales.

## 11. Stages

Each stage gets its own implementation plan and ships alone. A screen becomes local-first when its
stage lands; until then it is online-only.

| Stage | Contents | Rough effort |
|---|---|---|
| **0. Foundations** | Offline spike. Service worker + install prompt. Local DB. Outbox + sync engine. Server `sync` routes, migration, idempotency. Device registration, heartbeat. Status pill, sync centre, needs-internet screen. | 8–10 days |
| **1. Till** | Till reads the local DB. Offline sale, credit sale, packs, cancel, receipt numbering and printing. Offline staff unlock. Server charged-price sale path. Review list. Sales history with waiting marks. | 7–9 days |
| **2. Daily money** | Customers (create, edit, debt payments, statements), expenses, income, debts page. | 5–6 days |
| **3. Stock and suppliers** | Products and categories (create, edit, delete), stock adjustments, direct purchases, purchase orders + receive, suppliers and payments, packs read-only. | 9–11 days |
| **4. Limits and alerts** | 12 h / 60 h / 72 h states, rescue file, cron + app/bell/SMS alerts, offline stats view, hardening (two tills, clock skew, new deployment mid-outage), translations pass. | 5–6 days |

About **7–8 working weeks** for one developer; stages 2 and 3 can run in parallel after stage 1. These
are estimates, not measurements: stage 0's spike decides how reliable the rest is.

## 12. Risks

- **Next.js offline shell** (§4.1): if the spike fails, the fallback is a separate client-only bundle for
  the offline routes. Decided at the end of the spike.
- **Two tills offline in the same shop** each see only their own sales; stock on screen is wrong until
  both sync. Oversell already absorbs it; the banner says stock may be out of date.
- **Device loss** before sync loses those records. Mitigations: the 72 h limit, the warnings, the rescue
  file. There is no full protection without a second device in the shop.
- **Data on disk is not encrypted**; anyone with the Windows account can read the local copy (customers,
  prices, costs). Cost fields are hidden from cashiers in the UI only.
- **Rule drift.** The till shows a local guess (totals, balances) until the server's result replaces it.
  The local rules reuse `src/lib/cart-math.ts` and shared test cases with the server.

## 13. Testing

- Server: `src/lib/pos-sync.test.ts` (ordering, idempotency, per-kind conflict rules), SQL scenarios on
  the scratch Postgres (offline sale → price flag, duplicate customer merge, cancel after sync).
- POS: Vitest for the outbox, local projections and the limit state machine (fake clock, clock set back).
- End to end (Playwright, Chromium offline mode): cold start offline; 20 sales offline → reconnect →
  20 on the server, none twice; kill the tab mid-push; two devices; new deployment during an outage;
  72 h block and unblock; rescue file round trip.
