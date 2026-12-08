# Blink POS Offline — Stage 4 (Limits and Alerts) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A till that stays offline too long tells the cashier (banners, a countdown, a block at 72 h with a way out), tells the owner (Blink app notification, POS bell, SMS), and can always hand its waiting records over as a rescue file. Stats work offline from what the PC knows. The failure cases in spec §13 that are still untested get tests.

**Architecture:** On the till, one pure function turns "last completed sync + the latest clock reading ever seen + limits" into a phase (`synced / offline / warning / last_warning / blocked`). `enqueue` asks it before every write and refuses in the blocked phase, which is the only place new work is stopped. The sync context exposes the phase to a banner, the status pill and the sync centre. The server decides alerts with one pure function (`decideOfflineAlert`) fed by a 15-minute cron and by the heartbeat/push handlers; I/O around it is thin. A rescue file is the waiting operations as JSON; the server feeds them through the same `runOps` path, so uploading it twice, or after the till synced itself, changes nothing.

**Tech Stack:** as Stage 0 (Next.js 15, Serwist 9, Dexie 4, Vitest + fake-indexeddb; Hono + zod-openapi, Supabase, node:test, plpgsql).

**Spec:** `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md` (§7, §8, §9, §10, §12, §13) · **Stage 0:** `docs/superpowers/plans/2026-12-05-pos-offline-stage-0-foundations.md` · **Stage 1A:** `docs/superpowers/plans/2026-12-05-pos-offline-stage-1a-till-sales.md` · **Spike rules:** `docs/superpowers/specs/2026-12-05-pos-offline-spike-results.md`

**Depends on:** Stage 1A merged in both worktrees (per-operation `staffId`, `resolveStaff`, `recordSale`, the thin `/pos` page and `THIN_PAGES` in `sw.ts`). Stage 1B for the review list: the "records need review" notification opens `/settings/sync/review`. If 1B is not merged yet, point that one link at `/settings/sync` (Task 11, Step 5) and change it back later.

---

## Decisions this plan makes (confirm before executing)

1. **Phases and limits.** Limits come from the heartbeat (`POS_OFFLINE_WARN_H=12`, `POS_OFFLINE_BLOCK_H=72`) and are kept in local meta `limits`. *Last warning* starts `12 h` before the block (60 h with the defaults): `max(warn, block − 12 h)`. A warning at **500 waiting operations** is a separate flag that never blocks.
2. **"Offline age" = time since the last completed sync round**, read from local meta `lastSyncAt`, measured on the **larger of the PC clock and the latest clock reading ever kept** (`clockSeenAt`, only ever moves forward). `clockSeenAt` is advanced by every sync round, every `enqueue`, and a 60-second timer while the POS is open. On a successful sync `lastSyncAt` is set to that same larger value, so a clock set back during an outage can neither shorten the outage nor leave the till blocked after it synced. Cost, accepted: if the PC clock stays behind the kept reading after a sync, the age stays at 0 until the clock catches up. The server's clock is **not** used to correct this (spec says clock vs last seen); the server skew is only used for rescue files (decision 6).
3. **Blocking happens in one place: `enqueue`** (`outbox.ts`), inside its own IndexedDB transaction, so a refused write leaves nothing behind (no receipt number used, no local change). It throws `OfflineBlockedError` (message and `code` = `offline_blocked`). Screens only map that error to text. Reading, searching and reprinting never go through `enqueue`, so they keep working. A till that has **never synced** is not blocked (it has no data to be stale). While the first heartbeat of a session is still in flight (a few seconds) the guard already applies the stored `lastSyncAt`; a PC that was off for more than 72 h therefore refuses writes until its first round completes. Intended.
4. **Rescue file** = only the operations still `pending` on the till, ascending `seq`, with the device id, store id, the till's last measured clock skew and an `ops_count`; `format: "blink-pos-rescue"`, `version: 1`. Anyone signed in on the till may **download** it (it is their own PC's data, no cost fields). Only **owner / manager** may **upload** it (it can carry every cashier's sales; a cashier must not be able to replay a hand-edited file). Limits: 500 operations and 4 MB per request (Vercel's request body cap is 4.5 MB); the POS cuts the file into slices of ≤ 200 operations / ≤ 2 MB and sends them in order, and stops at the first slice the server answers `retry` for. The file itself is read in the browser up to 50 MB.
5. **Identity of a rescued operation = the ORIGINAL device.** The file's `device_id` must be a till of the signed-in store (unknown id or another store's id is refused), retired tills are accepted (rescuing a dead till is the point). The operations are applied exactly as if that till had pushed them: its receipt numbers, its `device_id` columns, its order, the `staff_id` each operation carries. The uploader is recorded separately: `pos_sync_ops.rescued_by_device_id`, `actor_user_id`, and one `pos_rescue_uploads` row per slice. A rescue upload does **not** mark the source till as seen, synced or alive.
6. **Clock for a rescue file.** The live path corrects `occurred_at` by `server_now − device_now`. A file is uploaded hours or days later, so that difference would be wrong. Instead the till stores `clockSkewMs` (Blink's time minus the PC's, measured at its last heartbeat) and the file carries it; the server passes `deviceNow = serverNow − skew` to the same `correctOccurredAt`. A file from a till that never measured a skew is taken as it is (skew 0).
7. **Presumed offline (server)** = no contact for **20 minutes** and not (`closed_cleanly` with nothing waiting). `closed_cleanly` is already `closing && pending = 0`. The closing beacon (`pagehide` → `sendBeacon` to `/sync-api/beat`) therefore only counts when the queue was empty; a till that closes with records waiting is, correctly, still "offline".
8. **Store opening hours.** A shop whose PC is switched off every night must not get "offline for 12 h" every morning. The cron keeps `quiet_open_min`: at each tick, while the till is quiet **and the store is open** (`storeOpenState`, so manual override and shifts past midnight are respected; no schedule = always open), it adds the time since the previous tick (at most 30 min per tick). The **12 h warning** needs `quiet_open_min ≥ 12 h`, i.e. 12 h of silence *during opening time*. The **60 h and 72 h levels** use the wall clock (they describe the till's own countdown) but also need **2 h of open-time silence**, so a PC that is simply off over a long weekend does not text the owner at 08:00 Monday before anybody has had a chance to start it. Nothing is announced while the store is closed; the first tick after it opens announces the **highest** level reached (skipped levels are not sent late). A till that reported **nothing waiting** at its last contact needs 24 h of open-time silence for the first level (nothing is at risk, and a store without a schedule cannot tell closed from offline). `quiet_open_min` goes back to 0 at every heartbeat.
9. **Once per outage.** `pos_devices.alert_state` is `none → warned → last_warning → blocked`; a level fires only when it is higher than the stored one, claimed with a conditional update so two overlapping cron runs cannot both send. The outage ends, and everything resets (`alert_state`, `sms_sent`, `backlog_ops`, `outage_started_at`), at the first heartbeat that reports an **empty queue** after the till had alerted or pushed a backlog; not at the first push, because a big backlog arrives in several pushes.
10. **SMS**: only at `last_warning` and `blocked`, at most 2 per device per outage (`sms_sent`), to the store owner, behind `isSmsAvailable()`. Language = the language the till last reported in its heartbeat (`pos_devices.lang`, default `fr`); there is no language column on `users`. An SMS never blocks or fails the notification.
11. **"Bell only"** means a notification created with `push: false`: it is saved in the same feed (so the POS bell shows it) and also appears in the Blink app's list, but does not buzz the phone. "App notification" means `push: true`. Kinds: `payload.kind = "pos_offline"` (with `payload.event`: `warned | last_warning | blocked | synced`) and `"pos_sync_review"`. Type `alert`, role `merchant`, `payload.store_id` set, so the mobile app needs no change.
12. **Sync finished / records to review.** At the end of an outage (decision 9): if the till's issues since the outage began need review → one `pos_sync_review` app notification ("N records synced, M need your review"); else if an alert had been raised **or** at least 25 backlog records arrived → one `pos_offline` `synced` bell-only notification. A flagged operation during normal online selling raises `pos_sync_review` at most once per device per hour.
13. **Offline stats: the smallest useful version.** `/stats` becomes a cacheable thin page. Every successful online load is stored in local meta (`stats:<range>`). Offline (or when the server action fails) the page shows that copy under "Offline. Showing the last figures from <time>", and **always** adds a card "Sold on this PC today" computed from the local `sales` table (revenue net of discount, sales, items; no profit, the till has no costs). Only roles that may open `/stats` (owner, manager, repair) see the cached figures. The dashboard, history and AI report stay online-only.
14. **Playwright is not added.** The login is a phone OTP, blink-server talks to the cloud Supabase through PostgREST (it cannot be pointed at the scratch Postgres), and a mock server would re-implement the very rules under test. The spec §13 cases are covered by unit/integration tests (Tasks 6 and 14) plus a scripted manual check list (Task 16). If the user later provides a test login, the manual script is already written as steps.
15. **Cron every 15 minutes** (`*/15 * * * *`); the first deployment needs the migration applied by the user.

## Scope

In: the above. Out (not in this plan): the review list screen (1B), offline PIN (1C), screens of stages 2 and 3, translating pre-existing screens, any change to the mobile app.

## Ground rules

Same as Stage 0 and 1A: work only in the worktrees `~/safwanPos-wt/pos-offline` (**POS**) and `~/blink-server-wt/pos-offline` (**SERVER**), branch `feat/pos-offline`; never push, deploy or run DDL on the cloud database (the user applies the migration); every UI text in `en`, `fr`, `ar`; no physical Tailwind classes (`ms-`/`ps-`/`start-`, never `ml-`/`pl-`/`left-`); commit after each task with the trailer `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Server tests need dummy env vars inline:

```bash
export SUPABASE_URL=http://localhost:54321 SUPABASE_ANON_KEY=dummy SUPABASE_SERVICE_ROLE_KEY=dummy \
  JWT_SECRET=0123456789012345678901234567890123456789 POS_JWT_SECRET=0123456789012345678901234567890123456789
```

Stage 1A is merged when this plan starts; if a quoted line below no longer matches the file, apply the same change to the equivalent line and keep the new behaviour.

## File map

**SERVER**
| File | Responsibility |
|---|---|
| `supabase/migrations/20261208120000_pos_offline_alerts.sql` | Additive: outage columns on `pos_devices`, `pos_sync_ops.rescued_by_device_id`, `pos_rescue_uploads` |
| `scripts/sql/pos-offline-alerts-scenarios.sql`, `scripts/sql/pos-offline-two-tills-scenarios.sql` | Scratch-DB scenarios |
| `src/db/schema/pos.ts` | Drizzle mirror of the new columns / table |
| `src/lib/pos-offline-alerts.ts` (+ test) | Pure: `decideOfflineAlert`, `nextQuietOpenMin`, heartbeat/push plans, notification texts (en/fr/ar) |
| `src/lib/pos-offline-notify.ts` (+ test) | Thin I/O: `runOfflineCheck`, `afterHeartbeat`, `afterPush`, `liveDeps` |
| `src/routes/cron/index.ts` | `POST /cron/pos-offline-check` |
| `src/lib/pos-sync-rescue.ts` (+ test) | Pure: rescue constants, `rescueDeviceNow`, `summarize` |
| `src/lib/pos-sync-store.ts` | `opStore(..., rescuedByDeviceId)` |
| `src/validators/pos-sync.ts`, `src/routes/pos/sync/index.ts` | `lang` in the heartbeat, `POST /pos/sync/rescue`, hooks in heartbeat/push |
| `src/lib/pos-sync-two-tills.test.ts` | Two tills, clock skew, repeated batches |
| `openapi.json`, `src/routes/pos/README.md` | Regenerated spec; short doc |

**POS**
| File | Responsibility |
|---|---|
| `src/lib/offline/offline-state.ts` (+ test) | Pure phase machine |
| `src/lib/offline/offline-guard.ts` (+ test) | `OfflineBlockedError`, `ratchetClock`, `assertWritable` |
| `src/lib/offline/outbox.ts`, `engine.ts`, `types.ts` | Guard in `enqueue`; clock, skew and language in the engine |
| `src/lib/offline/closing-beacon.ts` (+ test) | The `pagehide` heartbeat |
| `src/lib/offline/rescue-file.ts`, `rescue-transport.ts` (+ tests) | Build, parse, slice, upload |
| `src/app/sync-api/rescue/route.ts` | Bridge for the upload |
| `src/lib/offline/local-stats.ts`, `stats-cache.ts` (+ tests) | Today's totals from local sales; cached last figures |
| `src/context/sync-context.tsx` | `offline` view, timers, closing beacon |
| `src/components/sync/offline-banner.tsx`, `use-rescue-download.ts`, `rescue-upload.tsx`, `sync-pill.tsx`, `sync-centre.tsx` | UI |
| `src/components/main-layout.tsx`, `src/components/pos/pos-page-client.tsx` | Banner mount; blocked text on a refused sale |
| `src/components/stats/stats-page-client.tsx`, `local-today-card.tsx`, `src/app/sw.ts` | Offline stats; cache the `/stats` shell |
| `src/lib/store-notifications.ts` (+ test) | Where `pos_offline` / `pos_sync_review` open |
| `src/lib/offline/__tests__/hardening.test.ts` | Killed push, deployment mid-outage, clock set back |
| `src/locales/{en,fr,ar}/sync.json`, `stats.json` | New texts |

---

## Task 1: Migration, Drizzle mirror, scratch scenarios (SERVER)

**Files:**
- Create: `supabase/migrations/20261208120000_pos_offline_alerts.sql`, `scripts/sql/pos-offline-alerts-scenarios.sql`
- Modify: `src/db/schema/pos.ts`

- [ ] **Step 1: The scenarios first** — `scripts/sql/pos-offline-alerts-scenarios.sql`

```sql
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users (id) VALUES ('a4000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO users (id) VALUES ('a4000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO stores (id, owner_id, name) VALUES ('b4000000-0000-0000-0000-000000000001', 'a4000000-0000-0000-0000-000000000001', 'Alert scenario shop');
SELECT pos_device_register('b4000000-0000-0000-0000-000000000001', 'e4000000-0000-0000-0000-000000000001', 'till one', NULL);
SELECT pos_device_register('b4000000-0000-0000-0000-000000000001', 'e4000000-0000-0000-0000-000000000002', 'till two', NULL);

CREATE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'SCENARIO FAILED: %', label; END IF; RAISE NOTICE 'ok: %', label; END $$;

-- 1. A registered till starts with a clean outage record.
SELECT pg_temp.ok('defaults', (SELECT lang = 'fr' AND quiet_open_min = 0 AND sms_sent = 0 AND backlog_ops = 0
  AND alert_state = 'none' AND outage_started_at IS NULL AND last_check_at IS NULL AND review_notified_at IS NULL
  FROM pos_devices WHERE id = 'e4000000-0000-0000-0000-000000000001'));

-- 2. Every alert level and every language is accepted.
DO $$ DECLARE l text; BEGIN
  FOREACH l IN ARRAY ARRAY['warned', 'last_warning', 'blocked', 'none'] LOOP
    UPDATE pos_devices SET alert_state = l WHERE id = 'e4000000-0000-0000-0000-000000000001';
  END LOOP;
  FOREACH l IN ARRAY ARRAY['en', 'ar', 'fr'] LOOP
    UPDATE pos_devices SET lang = l WHERE id = 'e4000000-0000-0000-0000-000000000001';
  END LOOP;
END $$;

-- 3. A made-up level or language is refused.
DO $$ BEGIN
  BEGIN UPDATE pos_devices SET alert_state = 'bogus' WHERE id = 'e4000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN check_violation THEN RETURN; END;
  RAISE EXCEPTION 'SCENARIO FAILED: bad alert_state accepted';
END $$;
DO $$ BEGIN
  BEGIN UPDATE pos_devices SET lang = 'ch' WHERE id = 'e4000000-0000-0000-0000-000000000001';
  EXCEPTION WHEN check_violation THEN RETURN; END;
  RAISE EXCEPTION 'SCENARIO FAILED: bad lang accepted';
END $$;

-- 4. An operation delivered by another till's rescue upload keeps its own device, and survives that till being deleted.
INSERT INTO pos_sync_ops (op_id, store_id, device_id, seq, kind, occurred_at, status, rescued_by_device_id)
VALUES ('f4000000-0000-0000-0000-000000000001', 'b4000000-0000-0000-0000-000000000001', 'e4000000-0000-0000-0000-000000000001', 1, 'sync.ping', now(), 'applied', 'e4000000-0000-0000-0000-000000000002');
INSERT INTO pos_rescue_uploads (store_id, file_id, source_device_id, uploaded_by_device_id, ops, applied, duplicates)
VALUES ('b4000000-0000-0000-0000-000000000001', 'f4000000-0000-0000-0000-0000000000aa', 'e4000000-0000-0000-0000-000000000001', 'e4000000-0000-0000-0000-000000000002', 5, 4, 1);
DELETE FROM pos_devices WHERE id = 'e4000000-0000-0000-0000-000000000002';
SELECT pg_temp.ok('rescued_by cleared, op kept', (SELECT rescued_by_device_id IS NULL AND device_id = 'e4000000-0000-0000-0000-000000000001' FROM pos_sync_ops WHERE op_id = 'f4000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('upload row kept, uploader cleared', (SELECT uploaded_by_device_id IS NULL AND ops = 5 AND applied = 4 FROM pos_rescue_uploads WHERE file_id = 'f4000000-0000-0000-0000-0000000000aa'));

-- 5. Deleting the source till deletes its upload log with it.
DELETE FROM pos_devices WHERE id = 'e4000000-0000-0000-0000-000000000001';
SELECT pg_temp.ok('upload log cascades', (SELECT count(*) = 0 FROM pos_rescue_uploads WHERE file_id = 'f4000000-0000-0000-0000-0000000000aa'));
ROLLBACK;
```

- [ ] **Step 2: Run it and watch it fail** (the columns do not exist yet)

```bash
cd ~/blink-server-wt/pos-offline && scripts/scratch-db.sh start
scripts/scratch-db.sh psql -f scripts/sql/pos-offline-alerts-scenarios.sql
```
Expected: `ERROR:  column "lang" does not exist` (or `quiet_open_min`), exit non-zero.

- [ ] **Step 3: The migration** — `supabase/migrations/20261208120000_pos_offline_alerts.sql`

```sql
-- Blink POS offline, stage 4 — limits and alerts. ADDITIVE ONLY: nothing existing changes meaning.
--   pos_devices         what the alert check remembers about an outage (rules: src/lib/pos-offline-alerts.ts)
--   pos_sync_ops        which till's rescue upload delivered an operation
--   pos_rescue_uploads  one row per uploaded slice of a rescue file
-- Service-role only, like every pos_* table.

ALTER TABLE public.pos_devices
  ADD COLUMN IF NOT EXISTS lang text NOT NULL DEFAULT 'fr',                 -- language the till last reported (SMS language)
  ADD COLUMN IF NOT EXISTS outage_started_at timestamptz,                  -- first backlog push or first alert of this outage
  ADD COLUMN IF NOT EXISTS quiet_open_min integer NOT NULL DEFAULT 0,       -- minutes of silence while the store was open
  ADD COLUMN IF NOT EXISTS last_check_at timestamptz,                      -- last cron tick that looked at this till
  ADD COLUMN IF NOT EXISTS sms_sent integer NOT NULL DEFAULT 0,            -- SMS sent in this outage (max 2)
  ADD COLUMN IF NOT EXISTS backlog_ops integer NOT NULL DEFAULT 0,         -- operations that arrived late in this outage
  ADD COLUMN IF NOT EXISTS review_notified_at timestamptz;                 -- last "records need review" notification

ALTER TABLE public.pos_devices DROP CONSTRAINT IF EXISTS pos_devices_lang_check;
ALTER TABLE public.pos_devices ADD CONSTRAINT pos_devices_lang_check CHECK (lang IN ('en', 'fr', 'ar'));
-- alert_state existed since stage 0 and was never written; every row is 'none'.
ALTER TABLE public.pos_devices DROP CONSTRAINT IF EXISTS pos_devices_alert_state_check;
ALTER TABLE public.pos_devices ADD CONSTRAINT pos_devices_alert_state_check CHECK (alert_state IN ('none', 'warned', 'last_warning', 'blocked'));

CREATE INDEX IF NOT EXISTS idx_pos_devices_last_seen ON public.pos_devices (last_seen_at) WHERE retired_at IS NULL;

ALTER TABLE public.pos_sync_ops
  ADD COLUMN IF NOT EXISTS rescued_by_device_id uuid REFERENCES public.pos_devices(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.pos_rescue_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  file_id uuid NOT NULL,                                   -- one per upload run; its slices share it
  source_device_id uuid NOT NULL REFERENCES public.pos_devices(id) ON DELETE CASCADE,
  uploaded_by_device_id uuid REFERENCES public.pos_devices(id) ON DELETE SET NULL,
  uploaded_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  uploaded_by_staff_id uuid REFERENCES public.pos_staff(id) ON DELETE SET NULL,
  ops integer NOT NULL,
  applied integer NOT NULL DEFAULT 0,
  duplicates integer NOT NULL DEFAULT 0,
  review integer NOT NULL DEFAULT 0,
  rejected integer NOT NULL DEFAULT 0,
  retry integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pos_rescue_uploads_store ON public.pos_rescue_uploads (store_id, created_at DESC);

ALTER TABLE public.pos_rescue_uploads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_rescue_uploads FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
```

- [ ] **Step 4: Scenarios pass, and the migration can run twice**

```bash
scripts/scratch-db.sh reset
scripts/scratch-db.sh psql -f scripts/sql/pos-offline-alerts-scenarios.sql
scripts/scratch-db.sh apply supabase/migrations/20261208120000_pos_offline_alerts.sql
```
Expected: `reset` prints `replayed N migrations, 0 failed`; the scenarios print `NOTICE: ok: …` for 5 checks and no error; the second `apply` succeeds (idempotent).

- [ ] **Step 5: Drizzle mirror** — in `src/db/schema/pos.ts`, in `posDevices`, after `alertState: text("alert_state").notNull().default("none"),` add:

```ts
    lang: text("lang").notNull().default("fr"),
    outageStartedAt: ts("outage_started_at"),
    quietOpenMin: integer("quiet_open_min").notNull().default(0),
    lastCheckAt: ts("last_check_at"),
    smsSent: integer("sms_sent").notNull().default(0),
    backlogOps: integer("backlog_ops").notNull().default(0),
    reviewNotifiedAt: ts("review_notified_at"),
```
in `posSyncOps`, after `actorUserId: actorRef(),` add:
```ts
    rescuedByDeviceId: uuid("rescued_by_device_id").references(() => posDevices.id, { onDelete: "set null" }),
```
and after the `posSyncIssues` table add:
```ts
export const posRescueUploads = pgTable(
  "pos_rescue_uploads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    storeId: storeId(),
    fileId: uuid("file_id").notNull(),
    sourceDeviceId: uuid("source_device_id")
      .notNull()
      .references(() => posDevices.id, { onDelete: "cascade" }),
    uploadedByDeviceId: uuid("uploaded_by_device_id").references(() => posDevices.id, { onDelete: "set null" }),
    uploadedByUserId: actorRef("uploaded_by_user_id"),
    uploadedByStaffId: staffRef("uploaded_by_staff_id"),
    ops: integer("ops").notNull(),
    applied: integer("applied").notNull().default(0),
    duplicates: integer("duplicates").notNull().default(0),
    review: integer("review").notNull().default(0),
    rejected: integer("rejected").notNull().default(0),
    retry: integer("retry").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("idx_pos_rescue_uploads_store").on(t.storeId, t.createdAt)]
);
```

- [ ] **Step 6: Verify and commit**

```bash
npm run typecheck
git add -A && git commit -m "feat(pos-sync): outage columns, rescue audit table (additive migration + scenarios)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: typecheck clean.

---

## Task 2: When to alert — pure rules and texts (SERVER, test first)

**Files:**
- Create: `src/lib/pos-offline-alerts.ts`, `src/lib/pos-offline-alerts.test.ts`

- [ ] **Step 1: The tests** — `src/lib/pos-offline-alerts.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countBacklog,
  decideOfflineAlert,
  heartbeatPatch,
  nextQuietOpenMin,
  offlineText,
  outageIsOver,
  reviewDue,
  reviewText,
  syncedNote,
  syncedText,
  type AlertDevice,
  type PrevDevice,
} from "./pos-offline-alerts";
import { smsText } from "./sms-text";

const LIMITS = { warn_h: 12, block_h: 72 };
const T0 = Date.parse("2026-12-08T08:00:00.000Z");
const at = (hoursAfter: number) => new Date(T0 + hoursAfter * 3_600_000);
const iso = (d: Date) => d.toISOString();

/** A till last heard from at T0, never alerted, with records waiting. */
const device = (over: Partial<AlertDevice> = {}): AlertDevice => ({
  last_seen_at: iso(at(0)),
  closed_cleanly: false,
  pending_count: 3,
  alert_state: "none",
  quiet_open_min: 0,
  last_check_at: null,
  sms_sent: 0,
  retired_at: null,
  ...over,
});

/** Walks the cron: one tick every 15 minutes from `fromH` to `toH`, feeding each result back in. Returns the levels fired, in order. */
function walk(d0: AlertDevice, fromH: number, toH: number, open: (h: number) => boolean | null = () => true) {
  let d = d0;
  const fired: { level: string; h: number; sms: boolean }[] = [];
  for (let h = fromH; h <= toH + 1e-9; h += 0.25) {
    const dec = decideOfflineAlert(d, at(h), LIMITS, open(h));
    d = {
      ...d,
      quiet_open_min: dec.quiet_open_min,
      last_check_at: iso(at(h)),
      ...(dec.fire ? { alert_state: dec.fire, sms_sent: d.sms_sent + (dec.sms ? 1 : 0) } : {}),
    };
    if (dec.fire) fired.push({ level: dec.fire, h, sms: dec.sms });
  }
  return fired;
}

describe("decideOfflineAlert", () => {
  it("does nothing for a till that was heard from a moment ago", () => {
    const d = decideOfflineAlert(device(), new Date(T0 + 5 * 60_000), LIMITS, true);
    assert.equal(d.fire, null);
    assert.equal(d.quiet_open_min, 0);
  });

  it("does nothing for a till that closed cleanly with nothing waiting, however long it has been", () => {
    const d = decideOfflineAlert(device({ closed_cleanly: true, pending_count: 0 }), at(100), LIMITS, true);
    assert.equal(d.fire, null);
  });

  it("a till that closed with records waiting is still presumed offline", () => {
    const fired = walk(device({ closed_cleanly: false, pending_count: 40 }), 0.25, 13);
    assert.deepEqual(fired.map((f) => f.level), ["warned"]);
  });

  it("fires the 12 h warning once, about 12 h after the last contact, with no SMS", () => {
    const fired = walk(device(), 0.25, 30);
    assert.equal(fired.length, 1);
    assert.equal(fired[0].level, "warned");
    assert.equal(fired[0].sms, false);
    assert.ok(fired[0].h >= 12 && fired[0].h <= 12.5, `fired at ${fired[0].h} h`);
  });

  it("goes warned → last_warning (SMS) → blocked (SMS), each once, over a 3-day outage", () => {
    const fired = walk(device(), 0.25, 80);
    assert.deepEqual(fired.map((f) => [f.level, f.sms]), [["warned", false], ["last_warning", true], ["blocked", true]]);
    assert.ok(fired[1].h >= 60 && fired[1].h < 61, `last_warning at ${fired[1].h}`);
    assert.ok(fired[2].h >= 72 && fired[2].h < 73, `blocked at ${fired[2].h}`);
  });

  it("never sends a third SMS in one outage", () => {
    const d = decideOfflineAlert(device({ alert_state: "last_warning", sms_sent: 2, quiet_open_min: 4000, last_check_at: iso(at(72.5)) }), at(73), LIMITS, true);
    assert.equal(d.fire, "blocked");
    assert.equal(d.sms, false);
  });

  it("announces nothing while the store is closed, and only the highest level when it opens", () => {
    // Last contact Friday evening; closed all weekend; opens at hour 100.
    const closedUntil = (h: number) => h >= 100;
    const fired = walk(device(), 0.25, 104, closedUntil);
    assert.deepEqual(fired.map((f) => f.level), ["blocked"]);
    assert.ok(fired[0].h >= 102 && fired[0].h <= 102.5, `needs 2 h of open-time silence, fired at ${fired[0].h}`);
  });

  it("a shop closed overnight does not get 'offline for 12 h' every morning", () => {
    // PC switched off at 20:00 with nothing waiting and no beacon; shop open 08:00-20:00 (hour 12 = 08:00 next day).
    const d0 = device({ last_seen_at: iso(at(0)), pending_count: 0, closed_cleanly: false });
    const open = (h: number) => h >= 12; // the store is closed for the first 12 h
    const fired = walk(d0, 0.25, 13, open);
    assert.deepEqual(fired, []);
  });

  it("a till with nothing waiting needs 24 h of open-time silence for the first level", () => {
    const fired = walk(device({ pending_count: 0 }), 0.25, 26);
    assert.equal(fired.length, 1);
    assert.ok(fired[0].h >= 24 && fired[0].h <= 24.5, `fired at ${fired[0].h}`);
  });

  it("does not move a till that is already at a higher level back down", () => {
    const d = decideOfflineAlert(device({ alert_state: "blocked", quiet_open_min: 900, last_check_at: iso(at(14.75)) }), at(15), LIMITS, true);
    assert.equal(d.fire, null);
  });

  it("a retired till is never alerted about and its outage is closed", () => {
    const d = decideOfflineAlert(device({ retired_at: iso(at(1)), alert_state: "warned" }), at(100), LIMITS, true);
    assert.equal(d.fire, null);
    assert.equal(d.reset, true);
  });

  it("an unknown opening state (lookup failed) counts as open, so a real outage is not missed", () => {
    const fired = walk(device(), 0.25, 14, () => null);
    assert.deepEqual(fired.map((f) => f.level), ["warned"]);
  });

  it("uses custom limits", () => {
    const d = decideOfflineAlert(device({ quiet_open_min: 130, last_check_at: iso(at(7.75)) }), at(8), { warn_h: 4, block_h: 8 }, true);
    // lastH = max(4, 8 - 12) = 4: past the warn point the last warning comes first only after 2 h open-time silence; 8 h >= block
    assert.equal(d.fire, "blocked");
  });
});

describe("nextQuietOpenMin", () => {
  it("adds the time since the last tick while the store is open, at most 30 minutes per tick", () => {
    const d = device({ quiet_open_min: 100, last_check_at: iso(at(1)) });
    assert.equal(nextQuietOpenMin(d, at(1.25), true), 115);
    assert.equal(nextQuietOpenMin(d, at(10), true), 130);
  });
  it("adds nothing while the store is closed", () => {
    assert.equal(nextQuietOpenMin(device({ quiet_open_min: 100, last_check_at: iso(at(1)) }), at(1.25), false), 100);
  });
  it("starts counting at the last contact, not before it", () => {
    assert.equal(nextQuietOpenMin(device({ last_seen_at: iso(at(5)), last_check_at: iso(at(1)) }), at(5.25), true), 15);
  });
});

describe("heartbeat / push plans", () => {
  const now = at(1);
  it("a heartbeat marks the till seen and resets the quiet counter", () => {
    const p = heartbeatPatch({ pending: 4, oldest_pending_at: iso(at(0)), lang: "ar", app_version: "1.2" }, now);
    assert.equal(p.quiet_open_min, 0);
    assert.equal(p.closed_cleanly, false);
    assert.equal(p.lang, "ar");
    assert.equal(p.app_version, "1.2");
  });
  it("closed_cleanly needs the closing flag AND an empty queue", () => {
    assert.equal(heartbeatPatch({ pending: 0, closing: true }, now).closed_cleanly, true);
    assert.equal(heartbeatPatch({ pending: 2, closing: true }, now).closed_cleanly, false);
    assert.equal(heartbeatPatch({ pending: 0 }, now).closed_cleanly, false);
  });
  it("ignores a language it does not send texts in", () => {
    assert.equal("lang" in heartbeatPatch({ pending: 0, lang: "ch" }, now), false);
  });

  const prev = (over: Partial<PrevDevice> = {}): PrevDevice => ({ alert_state: "none", backlog_ops: 0, outage_started_at: null, review_notified_at: null, sms_sent: 0, ...over });
  it("an outage is over when the queue is empty after an alert or a backlog, not before", () => {
    assert.equal(outageIsOver(prev({ alert_state: "warned" }), 0), true);
    assert.equal(outageIsOver(prev({ backlog_ops: 30 }), 0), true);
    assert.equal(outageIsOver(prev({ alert_state: "warned" }), 5), false);
    assert.equal(outageIsOver(prev(), 0), false);
  });
  it("counts only late, new, settled operations as backlog", () => {
    const now2 = at(5);
    const ops = [
      { op_id: "a", occurred_at: iso(at(1)) }, // old
      { op_id: "b", occurred_at: iso(new Date(now2.getTime() - 60_000)) }, // a minute ago: live
      { op_id: "c", occurred_at: iso(at(2)) }, // old but already known
      { op_id: "d", occurred_at: iso(at(3)) }, // old but retry
      { op_id: "e", occurred_at: iso(at(4)) }, // old
    ];
    const results = [
      { op_id: "a", status: "applied", duplicate: false },
      { op_id: "b", status: "applied", duplicate: false },
      { op_id: "c", status: "applied", duplicate: true },
      { op_id: "d", status: "retry", duplicate: false },
      { op_id: "e", status: "review", duplicate: false },
    ];
    assert.equal(countBacklog(ops, results, now2), 2);
  });
  it("decides what to say when the outage ends", () => {
    assert.deepEqual(syncedNote(prev({ alert_state: "blocked", backlog_ops: 140 }), 3), { kind: "pos_sync_review", push: true });
    assert.deepEqual(syncedNote(prev({ alert_state: "warned", backlog_ops: 140 }), 0), { kind: "pos_offline", push: false });
    assert.deepEqual(syncedNote(prev({ backlog_ops: 25 }), 0), { kind: "pos_offline", push: false });
    assert.equal(syncedNote(prev({ backlog_ops: 24 }), 0), null);
  });
  it("sends a review notification at most once an hour", () => {
    assert.equal(reviewDue(null, now), true);
    assert.equal(reviewDue(iso(new Date(now.getTime() - 30 * 60_000)), now), false);
    assert.equal(reviewDue(iso(new Date(now.getTime() - 61 * 60_000)), now), true);
  });
});

describe("texts", () => {
  const ctx = { till: "Till 2", hours: 13, waiting: 212, blockInH: 59, blockH: 72 };
  it("is written in all three languages, and says what is at risk", () => {
    for (const level of ["warned", "last_warning", "blocked"] as const) {
      const t = offlineText(level, ctx);
      for (const c of [t.en, t.fr, t.ar]) {
        assert.ok(c.title.includes("Till 2"), `${level} title`);
        assert.ok(c.description.includes("212"), `${level} waiting count`);
      }
      assert.notEqual(t.en.title, t.fr.title);
      assert.notEqual(t.en.title, t.ar.title);
    }
  });
  it("leaves out the records sentence when nothing was waiting", () => {
    const t = offlineText("warned", { ...ctx, waiting: 0 });
    assert.ok(!t.en.description.includes("0 record"));
  });
  it("the last warning says how long is left", () => {
    assert.ok(offlineText("last_warning", { ...ctx, blockInH: 11 }).en.title.includes("11 h"));
  });
  it("the SMS is short and carries the Blink prefix", () => {
    for (const lang of ["en", "fr", "ar"] as const) {
      const sms = smsText(offlineText("last_warning", ctx).sms, lang);
      assert.ok(sms.startsWith("Blink: "));
      assert.ok(sms.length < 160, `${lang} sms is ${sms.length} chars`);
    }
  });
  it("synced and review notes name the till and the numbers", () => {
    assert.ok(syncedText({ till: "Till 2", count: 143 }).en.title.includes("143"));
    const r = reviewText({ till: "Till 2", count: 3, synced: 143 });
    assert.ok(r.fr.description.includes("3") && r.ar.description.includes("143"));
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

```bash
cd ~/blink-server-wt/pos-offline && npx tsx --test src/lib/pos-offline-alerts.test.ts
```
Expected: FAIL (`Cannot find module './pos-offline-alerts'`).

- [ ] **Step 3: The rules** — `src/lib/pos-offline-alerts.ts`

```ts
// Blink POS offline — when to tell the owner a till is offline (spec §9). PURE: no I/O, no clock of its own.
// The database and notification side is pos-offline-notify.ts.
import type { OfflineLimits } from "./pos-sync";
import { isSmsLang, type SmsSource } from "./sms-text";

/** No contact for this long = the till "went quiet". Heartbeats come every 2 minutes (5 at worst, backing off). */
export const QUIET_MS = 20 * 60_000;
/** The last warning starts this long before the block (60 h with the default 72 h). */
export const LAST_WARNING_BEFORE_BLOCK_H = 12;
/** The 60 h / 72 h levels also need this much silence while the store was open. */
export const OPEN_GRACE_MIN = 120;
/** A till that reported nothing waiting needs this many open hours of silence for the first level. */
export const EMPTY_QUEUE_WARN_H = 24;
/** One cron gap counts for at most this long (a cron that was down for a day must not add a day). */
export const MAX_TICK_MIN = 30;
export const MAX_SMS_PER_OUTAGE = 2;
/** An operation older than this when it reaches the server was queued while the till was cut off. */
export const BACKLOG_AGE_MS = QUIET_MS;
/** "Synced N records" is announced only for at least this many late records, or after an alert. */
export const SYNCED_MIN_RECORDS = 25;
export const REVIEW_NOTIFY_EVERY_MS = 60 * 60_000;

export type AlertLevel = "none" | "warned" | "last_warning" | "blocked";
export type FiredLevel = Exclude<AlertLevel, "none">;
const RANK: Record<AlertLevel, number> = { none: 0, warned: 1, last_warning: 2, blocked: 3 };

export const isAlertLevel = (v: unknown): v is AlertLevel => typeof v === "string" && Object.prototype.hasOwnProperty.call(RANK, v);

/** `true` open, `false` closed by its schedule, `null` unknown (counted as open). */
export type StoreOpen = boolean | null;

export interface AlertDevice {
  last_seen_at: string | null;
  closed_cleanly: boolean;
  pending_count: number;
  alert_state: AlertLevel;
  quiet_open_min: number;
  last_check_at: string | null;
  sms_sent: number;
  retired_at: string | null;
}

export interface AlertDecision {
  /** New value for `pos_devices.quiet_open_min`. */
  quiet_open_min: number;
  /** The level to announce now, or null. */
  fire: FiredLevel | null;
  sms: boolean;
  /** The outage is over for another reason (till retired): clear the outage columns. */
  reset: boolean;
  /** Hours since the last contact. */
  silent_h: number;
}

/** Minutes of silence while the store was open, after this tick. */
export function nextQuietOpenMin(d: Pick<AlertDevice, "last_seen_at" | "quiet_open_min" | "last_check_at">, now: Date, storeOpen: StoreOpen): number {
  const seen = d.last_seen_at ? Date.parse(d.last_seen_at) : NaN;
  if (Number.isNaN(seen) || storeOpen === false) return d.quiet_open_min;
  const checked = d.last_check_at ? Date.parse(d.last_check_at) : NaN;
  const from = Number.isNaN(checked) ? seen : Math.max(seen, checked);
  const gapMin = Math.min(MAX_TICK_MIN, Math.max(0, (now.getTime() - from) / 60_000));
  return Math.round(d.quiet_open_min + gapMin);
}

export function decideOfflineAlert(d: AlertDevice, now: Date, limits: OfflineLimits, storeOpen: StoreOpen): AlertDecision {
  const seen = d.last_seen_at ? Date.parse(d.last_seen_at) : NaN;
  const silentMs = Number.isNaN(seen) ? 0 : Math.max(0, now.getTime() - seen);
  const silent_h = silentMs / 3_600_000;
  const idle = (reset: boolean): AlertDecision => ({ quiet_open_min: 0, fire: null, sms: false, reset, silent_h });

  if (d.retired_at) return idle(d.alert_state !== "none");
  const quiet = !Number.isNaN(seen) && silentMs >= QUIET_MS;
  const closedCleanly = d.closed_cleanly && d.pending_count === 0;
  if (!quiet || closedCleanly) return idle(false);

  const open = nextQuietOpenMin(d, now, storeOpen);
  const warnH = d.pending_count > 0 ? limits.warn_h : Math.max(limits.warn_h, EMPTY_QUEUE_WARN_H);
  const lastH = Math.max(limits.warn_h, limits.block_h - LAST_WARNING_BEFORE_BLOCK_H);
  const confirmed = open >= OPEN_GRACE_MIN;

  let target: AlertLevel = "none";
  if (confirmed && silent_h >= limits.block_h) target = "blocked";
  else if (confirmed && silent_h >= lastH) target = "last_warning";
  else if (open / 60 >= warnH) target = "warned";

  const fire = storeOpen !== false && RANK[target] > RANK[d.alert_state] ? (target as FiredLevel) : null;
  const sms = (fire === "last_warning" || fire === "blocked") && d.sms_sent < MAX_SMS_PER_OUTAGE;
  return { quiet_open_min: open, fire, sms, reset: false, silent_h };
}

// ─── Heartbeat and push ─────────────────────────────────────────────

export interface PrevDevice {
  alert_state: AlertLevel;
  backlog_ops: number;
  outage_started_at: string | null;
  review_notified_at: string | null;
  sms_sent: number;
}

/** The `pos_devices` update for one heartbeat. */
export function heartbeatPatch(
  body: { pending: number; oldest_pending_at?: string | null; closing?: boolean; lang?: string; app_version?: string },
  now: Date
) {
  return {
    last_seen_at: now.toISOString(),
    pending_count: body.pending,
    oldest_pending_at: body.oldest_pending_at ?? null,
    // The beacon only counts as a clean close when nothing was left waiting.
    closed_cleanly: body.closing === true && body.pending === 0,
    quiet_open_min: 0,
    ...(isSmsLang(body.lang) ? { lang: body.lang } : {}),
    ...(body.app_version ? { app_version: body.app_version } : {}),
  };
}

/** The outage ends at the first heartbeat that reports an empty queue after an alert or a late backlog. */
export const outageIsOver = (prev: PrevDevice, pendingNow: number) => pendingNow === 0 && (prev.alert_state !== "none" || prev.backlog_ops > 0);

export const OUTAGE_RESET = { alert_state: "none", sms_sent: 0, backlog_ops: 0, outage_started_at: null } as const;

/** Late, new, settled operations of one push (a retry or an already-known operation is not backlog). */
export function countBacklog(
  ops: { op_id: string; occurred_at: string }[],
  results: { op_id: string; status: string; duplicate: boolean }[],
  now: Date
): number {
  const when = new Map(ops.map((o) => [o.op_id, Date.parse(o.occurred_at)]));
  let n = 0;
  for (const r of results) {
    if (r.duplicate || r.status === "retry") continue;
    const t = when.get(r.op_id);
    if (t !== undefined && !Number.isNaN(t) && now.getTime() - t >= BACKLOG_AGE_MS) n++;
  }
  return n;
}

export type SyncedNote = { kind: "pos_sync_review"; push: true } | { kind: "pos_offline"; push: false } | null;

/** What the owner is told when an outage ends. */
export function syncedNote(prev: PrevDevice, reviewCount: number): SyncedNote {
  if (reviewCount > 0) return { kind: "pos_sync_review", push: true };
  if (prev.alert_state !== "none" || prev.backlog_ops >= SYNCED_MIN_RECORDS) return { kind: "pos_offline", push: false };
  return null;
}

export function reviewDue(lastNotifiedAt: string | null, now: Date): boolean {
  const last = lastNotifiedAt ? Date.parse(lastNotifiedAt) : NaN;
  return Number.isNaN(last) || now.getTime() - last >= REVIEW_NOTIFY_EVERY_MS;
}

// ─── Texts (en / fr / ar). The Arabic keeps the number after the noun, so no plural forms are needed. ──

export interface Copy {
  title: string;
  description: string;
}
export interface AlertText {
  en: Copy;
  fr: Copy;
  ar: Copy;
  /** Short SMS: `smsText(sms, lang)` gives "Blink: <title>\n<action>". */
  sms: SmsSource;
}

const recsEn = (n: number) => (n === 1 ? "1 record is" : `${n} records are`);
const recsFr = (n: number) => (n === 1 ? "1 enregistrement est" : `${n} enregistrements sont`);

interface OfflineCtx {
  till: string;
  /** Whole hours without contact. */
  hours: number;
  /** Records the till reported waiting at its last contact. */
  waiting: number;
  /** Hours left before it stops selling. */
  blockInH: number;
  blockH: number;
}

function smsOf(en: Copy, fr: Copy, ar: Copy, a: { en: string; fr: string; ar: string }): SmsSource {
  return {
    title: en.title,
    description: a.en,
    content_eng: { title: en.title, description: a.en },
    content_fr: { title: fr.title, description: a.fr },
    content_ar: { title: ar.title, description: a.ar },
  };
}

export function offlineText(level: FiredLevel, c: OfflineCtx): AlertText {
  const wEn = c.waiting > 0 ? ` ${recsEn(c.waiting)} saved only on that PC.` : "";
  const wFr = c.waiting > 0 ? ` ${recsFr(c.waiting)} enregistrés uniquement sur ce PC.` : "";
  const wAr = c.waiting > 0 ? ` السجلات المحفوظة على ذلك الحاسوب فقط: ${c.waiting}.` : "";
  if (level === "warned") {
    const en = { title: `${c.till} is offline`, description: `${c.till} has not reached Blink for ${c.hours} h.${wEn} It stops selling in ${c.blockInH} h. Check its internet connection.` };
    const fr = { title: `${c.till} est hors ligne`, description: `${c.till} n'a pas joint Blink depuis ${c.hours} h.${wFr} Elle cessera de vendre dans ${c.blockInH} h. Vérifiez sa connexion internet.` };
    const ar = { title: `${c.till} بدون انترنيت`, description: `لم يتصل ${c.till} بـ Blink منذ ${c.hours} ساعة.${wAr} سيتوقف عن البيع بعد ${c.blockInH} ساعة. تحقق من اتصاله بالانترنيت.` };
    return { en, fr, ar, sms: smsOf(en, fr, ar, { en: "Check its internet connection.", fr: "Vérifiez sa connexion internet.", ar: "تحقق من اتصاله بالانترنيت." }) };
  }
  if (level === "last_warning") {
    const en = { title: `${c.till} stops selling in ${c.blockInH} h`, description: `${c.till} has been offline for ${c.hours} h.${wEn} At ${c.blockH} h it cannot record new sales until it syncs. Connect it to the internet now.` };
    const fr = { title: `${c.till} cessera de vendre dans ${c.blockInH} h`, description: `${c.till} est hors ligne depuis ${c.hours} h.${wFr} À ${c.blockH} h elle ne pourra plus enregistrer de ventes tant qu'elle ne s'est pas synchronisée. Connectez-la à internet maintenant.` };
    const ar = { title: `سيتوقف ${c.till} عن البيع بعد ${c.blockInH} ساعة`, description: `${c.till} بدون انترنيت منذ ${c.hours} ساعة.${wAr} عند ${c.blockH} ساعة لن يتمكن من تسجيل مبيعات جديدة حتى يتزامن. صله بالانترنيت الآن.` };
    return { en, fr, ar, sms: smsOf(en, fr, ar, { en: "Connect it to the internet.", fr: "Connectez-la à internet.", ar: "صله بالانترنيت." }) };
  }
  const en = { title: `${c.till} stopped selling`, description: `${c.till} has been offline for ${c.hours} h and can no longer record new sales.${wEn} Connect it to the internet, or download its rescue file and upload it from another till in Sync.` };
  const fr = { title: `${c.till} a cessé de vendre`, description: `${c.till} est hors ligne depuis ${c.hours} h et ne peut plus enregistrer de ventes.${wFr} Connectez-la à internet, ou téléchargez son fichier de secours et envoyez-le depuis une autre caisse dans Synchronisation.` };
  const ar = { title: `توقف ${c.till} عن البيع`, description: `${c.till} بدون انترنيت منذ ${c.hours} ساعة ولم يعد بإمكانه تسجيل مبيعات جديدة.${wAr} صله بالانترنيت، أو نزّل ملف الإنقاذ وارفعه من صندوق آخر في المزامنة.` };
  return { en, fr, ar, sms: smsOf(en, fr, ar, { en: "Connect it to the internet to sell again.", fr: "Connectez-la à internet pour revendre.", ar: "صله بالانترنيت ليستأنف البيع." }) };
}

export function syncedText(c: { till: string; count: number }): AlertText {
  const en = { title: `${c.till} synced ${c.count} records`, description: `${c.till} is back online and all its saved records reached Blink.` };
  const fr = { title: `${c.till} a synchronisé ${c.count} enregistrements`, description: `${c.till} est de retour en ligne et tous ses enregistrements sont arrivés chez Blink.` };
  const ar = { title: `زامن ${c.till} ${c.count} سجلاً`, description: `عاد ${c.till} إلى الانترنيت ووصلت كل سجلاته المحفوظة إلى Blink.` };
  return { en, fr, ar, sms: smsOf(en, fr, ar, { en: "", fr: "", ar: "" }) };
}

export function reviewText(c: { till: string; count: number; synced: number }): AlertText {
  const en = { title: `${c.count} records need your review`, description: `${c.till} sent ${c.synced} records and ${c.count} of them need a look (a different price, a deleted product, a credit limit…). Open Sync to review them.` };
  const fr = { title: `${c.count} enregistrements à vérifier`, description: `${c.till} a envoyé ${c.synced} enregistrements dont ${c.count} demandent votre attention (prix différent, produit supprimé, plafond de crédit…). Ouvrez Synchronisation pour les vérifier.` };
  const ar = { title: `سجلات تحتاج مراجعتك: ${c.count}`, description: `أرسل ${c.till} ${c.synced} سجلاً، منها ${c.count} تحتاج إلى نظرة (سعر مختلف، منتج محذوف، حد الدين…). افتح المزامنة لمراجعتها.` };
  return { en, fr, ar, sms: smsOf(en, fr, ar, { en: "", fr: "", ar: "" }) };
}
```
- [ ] **Step 4: Run the tests** — expect all green

```bash
npx tsx --test src/lib/pos-offline-alerts.test.ts
```
Expected: PASS (about 28 assertions across 5 `describe` groups). If the "overnight" or "weekend" case fails by one tick, the cause is the accrual (`nextQuietOpenMin` must not count closed time and must start at `last_seen_at`), not the thresholds: fix the code, never the numbers in the test.

- [ ] **Step 5: Commit**

```bash
npm run typecheck
git add -A && git commit -m "feat(pos-sync): pure rules for offline alerts (levels, open hours, SMS cap, texts in 3 languages)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 3: The cron check — thin I/O around the rules (SERVER, test first)

**Files:**
- Create: `src/lib/pos-offline-notify.ts`, `src/lib/pos-offline-notify.test.ts`
- Modify: `src/routes/cron/index.ts`

- [ ] **Step 1: The tests** — `src/lib/pos-offline-notify.test.ts`. They run `runOfflineCheck` against fake dependencies; no database.

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runOfflineCheck, type AlertDeps, type Candidate } from "./pos-offline-notify";

const NOW = new Date("2026-12-10T10:00:00.000Z");
const LIMITS = { warn_h: 12, block_h: 72 };

const cand = (over: Partial<Candidate> = {}): Candidate => ({
  id: "d1",
  store_id: "s1",
  name: "Till 2",
  lang: "fr",
  last_seen_at: new Date(NOW.getTime() - 13 * 3_600_000).toISOString(),
  closed_cleanly: false,
  pending_count: 212,
  alert_state: "none",
  quiet_open_min: 14 * 60,
  last_check_at: new Date(NOW.getTime() - 15 * 60_000).toISOString(),
  sms_sent: 0,
  outage_started_at: null,
  retired_at: null,
  store: { owner_id: "u1", name: "Shop", hours: null, is_open: true, manual_override: false },
  ...over,
});

function deps(rows: Candidate[], over: Partial<AlertDeps> = {}) {
  const log = { claims: [] as { id: string; expected: string; patch: Record<string, unknown> }[], notes: [] as { kind: string; event: string; push: boolean; userId: string }[], sms: [] as { userId: string; text: string }[] };
  const d: AlertDeps = {
    now: () => NOW,
    limits: LIMITS,
    loadCandidates: async () => rows,
    claim: async (row, patch) => {
      log.claims.push({ id: row.id, expected: row.alert_state, patch });
      return true;
    },
    notify: async (n) => {
      log.notes.push({ kind: n.payload.kind, event: n.payload.event, push: n.push, userId: n.userId });
      return true;
    },
    sendSms: async (userId, text) => {
      log.sms.push({ userId, text });
      return true;
    },
    ...over,
  };
  return { d, log };
}

describe("runOfflineCheck", () => {
  it("raises the 12 h warning: app notification with push, no SMS, state claimed first", async () => {
    const { d, log } = deps([cand()]);
    const r = await runOfflineCheck(d);
    assert.deepEqual(r.fired, [{ device_id: "d1", level: "warned" }]);
    assert.equal(log.claims.length, 1);
    assert.equal(log.claims[0].patch.alert_state, "warned");
    assert.equal(log.notes.length, 1);
    assert.deepEqual([log.notes[0].kind, log.notes[0].event, log.notes[0].push, log.notes[0].userId], ["pos_offline", "warned", true, "u1"]);
    assert.equal(log.sms.length, 0);
  });

  it("texts the owner at the last warning, in the till's language, and counts it", async () => {
    const row = cand({ lang: "ar", last_seen_at: new Date(NOW.getTime() - 61 * 3_600_000).toISOString(), alert_state: "warned", quiet_open_min: 61 * 60 });
    const { d, log } = deps([row]);
    await runOfflineCheck(d);
    assert.equal(log.sms.length, 1);
    assert.ok(log.sms[0].text.startsWith("Blink: "));
    assert.ok(/[؀-ۿ]/.test(log.sms[0].text), "Arabic text");
    assert.equal(log.claims[0].patch.sms_sent, 1);
  });

  it("does not text when the gateway refuses, and still notifies", async () => {
    const row = cand({ last_seen_at: new Date(NOW.getTime() - 73 * 3_600_000).toISOString(), alert_state: "last_warning", sms_sent: 1, quiet_open_min: 73 * 60 });
    const { d, log } = deps([row], { sendSms: async () => false });
    const r = await runOfflineCheck(d);
    assert.equal(r.fired[0].level, "blocked");
    assert.equal(log.notes.length, 1);
  });

  it("skips a till another cron run already claimed", async () => {
    const { d, log } = deps([cand()], { claim: async () => false });
    const r = await runOfflineCheck(d);
    assert.deepEqual(r.fired, []);
    assert.equal(log.notes.length, 0);
  });

  it("puts the state back when the notification could not be saved, so the next tick retries", async () => {
    const claims: Record<string, unknown>[] = [];
    const { d } = deps([cand()], {
      claim: async (_row, patch) => {
        claims.push(patch);
        return true;
      },
      notify: async () => false,
    });
    const r = await runOfflineCheck(d);
    assert.deepEqual(r.fired, []);
    assert.equal(claims.length, 2);
    assert.equal(claims[1].alert_state, "none");
  });

  it("sends nothing for a store without an owner, but still records the quiet minutes", async () => {
    const { d, log } = deps([cand({ store: { owner_id: null, name: "Shop", hours: null, is_open: true, manual_override: false } })]);
    const r = await runOfflineCheck(d);
    assert.deepEqual(r.fired, []);
    assert.equal(log.notes.length, 0);
    assert.equal(log.claims.length, 1);
  });

  it("holds every announcement while the store is closed by its schedule", async () => {
    const shut = { owner_id: "u1", name: "Shop", is_open: true, manual_override: false, hours: Object.fromEntries(["sat", "sun", "mon", "tue", "wed", "thu", "fri"].map((k) => [k, { enabled: false, shifts: [] }])) };
    const { d, log } = deps([cand({ store: shut })]);
    const r = await runOfflineCheck(d);
    assert.deepEqual(r.fired, []);
    assert.equal(log.notes.length, 0);
  });

  it("closes the outage of a retired till without a notification", async () => {
    const { d, log } = deps([cand({ retired_at: NOW.toISOString(), alert_state: "warned" })]);
    await runOfflineCheck(d);
    assert.equal(log.claims[0].patch.alert_state, "none");
    assert.equal(log.notes.length, 0);
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

```bash
export SUPABASE_URL=http://localhost:54321 SUPABASE_ANON_KEY=dummy SUPABASE_SERVICE_ROLE_KEY=dummy JWT_SECRET=0123456789012345678901234567890123456789 POS_JWT_SECRET=0123456789012345678901234567890123456789
npx tsx --test src/lib/pos-offline-notify.test.ts
```
Expected: FAIL (`Cannot find module './pos-offline-notify'`).

- [ ] **Step 3: The module** — `src/lib/pos-offline-notify.ts`

```ts
// Blink POS offline — raising the alerts (spec §9). Thin I/O around pos-offline-alerts.ts:
//   runOfflineCheck   the 15-minute cron
//   afterHeartbeat / afterPush   the end of an outage, and "records need review" (Task 4)
// Notifications go through the merchant feed (`payload.kind`), so the Blink app needs no change.
import { env } from "../config/env";
import {
  decideOfflineAlert,
  isAlertLevel,
  offlineText,
  OUTAGE_RESET,
  type AlertDevice,
  type AlertLevel,
  type AlertText,
  type FiredLevel,
} from "./pos-offline-alerts";
import { offlineLimits, type OfflineLimits } from "./pos-sync";
import { createNotification } from "./notifications";
import { isSmsAvailable, sendSmsTo } from "./sms-gate";
import { phonesFor } from "./notification-sms";
import { isSmsLang, smsText } from "./sms-text";
import { storeOpenState } from "./store-categories";
import { supabaseAdmin } from "./supabase";

export interface Candidate extends AlertDevice {
  id: string;
  store_id: string;
  name: string;
  lang: string;
  outage_started_at: string | null;
  store: { owner_id: string | null; name: string; hours: unknown; is_open: boolean | null; manual_override: boolean | null } | null;
}

export interface OutNotification {
  userId: string;
  storeId: string;
  push: boolean;
  text: AlertText;
  payload: { kind: "pos_offline" | "pos_sync_review"; event: string; device_id: string; [k: string]: unknown };
}

/** Everything the check touches outside the rules; tests pass fakes. */
export interface AlertDeps {
  now(): Date;
  limits: OfflineLimits;
  loadCandidates(cutoffIso: string): Promise<Candidate[]>;
  /** Conditional update: only if the row still has `row.alert_state` and `row.last_check_at`. False = someone else got there first. */
  claim(row: Candidate, patch: Record<string, unknown>): Promise<boolean>;
  /** Saves the notification (and the push when `push`). False = it could not be saved. */
  notify(n: OutNotification): Promise<boolean>;
  /** Queues one SMS. False = not sent (gateway off, no phone, refused). */
  sendSms(userId: string, text: string): Promise<boolean>;
}

const openNow = (c: Candidate, now: Date): boolean | null => {
  if (!c.store) return null;
  try {
    return storeOpenState({ hours: c.store.hours, is_open: c.store.is_open ?? true, manual_override: c.store.manual_override ?? false }, now).is_open;
  } catch {
    return null;
  }
};

export async function runOfflineCheck(deps: AlertDeps): Promise<{ checked: number; fired: { device_id: string; level: FiredLevel }[] }> {
  const now = deps.now();
  const rows = await deps.loadCandidates(new Date(now.getTime() - 20 * 60_000).toISOString());
  const fired: { device_id: string; level: FiredLevel }[] = [];

  for (const row of rows) {
    const dec = decideOfflineAlert(row, now, deps.limits, openNow(row, now));
    const owner = row.store?.owner_id ?? null;
    const announce = dec.fire !== null && owner !== null;
    const patch: Record<string, unknown> = {
      quiet_open_min: dec.quiet_open_min,
      last_check_at: now.toISOString(),
      ...(dec.reset ? OUTAGE_RESET : {}),
      ...(announce ? { alert_state: dec.fire, outage_started_at: row.outage_started_at ?? row.last_seen_at, sms_sent: row.sms_sent + (dec.sms ? 1 : 0) } : {}),
    };
    // Claim first: two overlapping cron runs must not both send.
    if (!(await deps.claim(row, patch))) continue;
    if (!announce || !dec.fire || !owner) continue;

    const level = dec.fire;
    const text = offlineText(level, {
      till: row.name,
      hours: Math.floor(dec.silent_h),
      waiting: row.pending_count,
      blockInH: Math.max(0, Math.ceil(deps.limits.block_h - dec.silent_h)),
      blockH: deps.limits.block_h,
    });
    const saved = await deps.notify({ userId: owner, storeId: row.store_id, push: true, text, payload: { kind: "pos_offline", event: level, device_id: row.id, till: row.name } });
    if (!saved) {
      // Nothing reached the owner: undo the claim so the next tick tries again.
      await deps.claim({ ...row, alert_state: level, last_check_at: now.toISOString() }, { alert_state: row.alert_state, sms_sent: row.sms_sent, outage_started_at: row.outage_started_at });
      continue;
    }
    if (dec.sms) await deps.sendSms(owner, smsText(text.sms, isSmsLang(row.lang) ? row.lang : "fr")).catch((e) => console.error("[pos offline sms]", e));
    fired.push({ device_id: row.id, level });
  }
  return { checked: rows.length, fired };
}

// ─── Live dependencies ──────────────────────────────────────────────

const CANDIDATE_COLS =
  "id, store_id, name, lang, last_seen_at, closed_cleanly, pending_count, alert_state, quiet_open_min, last_check_at, sms_sent, outage_started_at, retired_at, store:stores(owner_id, name, hours, is_open, manual_override)";

export async function notifyOwner(n: OutNotification): Promise<boolean> {
  const row = await createNotification({
    userId: n.userId,
    role: "merchant",
    type: "alert",
    title: n.text.en.title,
    description: n.text.en.description,
    contentEng: n.text.en,
    contentFr: n.text.fr,
    contentAr: n.text.ar,
    payload: { ...n.payload, store_id: n.storeId },
    push: n.push,
  }).catch((e) => {
    console.error("[pos offline notify]", e instanceof Error ? e.message : e);
    return null;
  });
  return row !== null;
}

/** Text one user. Never throws; false when nothing was queued. */
export async function smsOwner(userId: string, text: string): Promise<boolean> {
  try {
    if (!(await isSmsAvailable())) return false;
    const { phones } = await phonesFor([userId]);
    if (!phones.length) return false;
    await sendSmsTo(phones, text);
    return true;
  } catch (e) {
    console.error("[pos offline sms]", e instanceof Error ? e.message : e);
    return false;
  }
}

export function liveAlertDeps(): AlertDeps {
  return {
    now: () => new Date(),
    limits: offlineLimits(env),
    async loadCandidates(cutoffIso) {
      // Went quiet without a clean close, OR carries an outage that must be reset (a clean close, a retire).
      const { data, error } = await supabaseAdmin
        .from("pos_devices")
        .select(CANDIDATE_COLS)
        .or(`and(last_seen_at.lt.${cutoffIso},closed_cleanly.eq.false),alert_state.neq.none`)
        .limit(1000);
      if (error) throw new Error(error.message);
      return ((data ?? []) as any[]).map((r) => ({ ...r, alert_state: isAlertLevel(r.alert_state) ? (r.alert_state as AlertLevel) : "none", store: Array.isArray(r.store) ? (r.store[0] ?? null) : r.store })) as Candidate[];
    },
    async claim(row, patch) {
      let q = supabaseAdmin.from("pos_devices").update(patch).eq("id", row.id).eq("alert_state", row.alert_state);
      q = row.last_check_at ? q.eq("last_check_at", row.last_check_at) : q.is("last_check_at", null);
      const { data, error } = await q.select("id");
      if (error) {
        console.error("[pos offline] claim", error.message);
        return false;
      }
      return (data?.length ?? 0) > 0;
    },
    notify: notifyOwner,
    sendSms: smsOwner,
  };
}

```

- [ ] **Step 4: Run the tests** — expect green

```bash
npx tsx --test src/lib/pos-offline-notify.test.ts src/lib/pos-offline-alerts.test.ts
npm run typecheck
```
Expected: all pass, typecheck clean. (The "undo the claim" test relies on the second `claim` call being made with the previous `alert_state`; do not skip it.)

- [ ] **Step 5: The cron route** — `src/routes/cron/index.ts`. Add to the imports:

```ts
import { liveAlertDeps, runOfflineCheck } from "../../lib/pos-offline-notify";
```
and before `export default app;`:

```ts
// POST /cron/pos-offline-check — tills that went quiet without a clean close: app notification + POS bell at 12 h,
// plus SMS at the last warning (60 h) and when selling stops (72 h). Each level fires once per outage
// (pos_devices.alert_state); overlapping runs are safe (conditional update). Wire a cPanel Cron Job every 15 minutes:
//   */15 * * * * curl -sS -X POST https://blink.greenpedal.net/cron/pos-offline-check -H "x-cron-secret: $CRON_SECRET"
app.post("/pos-offline-check", requireCronSecret, async (c) => {
  return c.json(await runOfflineCheck(liveAlertDeps()));
});
```

- [ ] **Step 6: Verify and commit**

```bash
npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): POST /cron/pos-offline-check (app notification, bell and SMS once per outage)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: the whole server suite passes.

---

## Task 4: Closing beacon, end of outage and review notifications on heartbeat and push (SERVER, test first)

**Files:**
- Modify: `src/lib/pos-offline-notify.ts`, `src/lib/pos-offline-notify.test.ts`, `src/validators/pos-sync.ts`, `src/routes/pos/sync/index.ts`

- [ ] **Step 1: Tests first** — append to `src/lib/pos-offline-notify.test.ts` (add `afterHeartbeat, afterPush, type SyncDeps` to the import from `./pos-offline-notify`):

```ts
function syncDeps(over: Partial<SyncDeps> = {}) {
  const log = { updates: [] as Record<string, unknown>[], notes: [] as { kind: string; event: string; push: boolean; title: string }[] };
  const d: SyncDeps = {
    now: () => NOW,
    countIssues: async () => 0,
    updateDevice: async (_id, patch, where) => {
      log.updates.push({ ...patch, _where: where ?? null });
      return true;
    },
    ownerOf: async () => "u1",
    notify: async (n) => {
      log.notes.push({ kind: n.payload.kind, event: n.payload.event, push: n.push, title: n.text.en.title });
      return true;
    },
    ...over,
  };
  return { d, log };
}
const prev = (over: Record<string, unknown> = {}) => ({ alert_state: "warned" as const, backlog_ops: 143, outage_started_at: new Date(NOW.getTime() - 14 * 3_600_000).toISOString(), review_notified_at: null, sms_sent: 0, ...over });
const dev = { id: "d1", store_id: "s1", name: "Till 2" };

describe("afterHeartbeat", () => {
  it("does nothing while records are still waiting", async () => {
    const { d, log } = syncDeps();
    await afterHeartbeat(d, dev, prev(), 5);
    assert.equal(log.updates.length, 0);
    assert.equal(log.notes.length, 0);
  });

  it("ends the outage when the queue is empty: resets, and says it synced (bell only)", async () => {
    const { d, log } = syncDeps();
    await afterHeartbeat(d, dev, prev(), 0);
    assert.equal(log.updates[0].alert_state, "none");
    assert.equal(log.updates[0].backlog_ops, 0);
    assert.equal(log.notes.length, 1);
    assert.deepEqual([log.notes[0].kind, log.notes[0].event, log.notes[0].push], ["pos_offline", "synced", false]);
    assert.ok(log.notes[0].title.includes("143"));
  });

  it("asks for a review with a push when the outage produced flagged records", async () => {
    const { d, log } = syncDeps({ countIssues: async () => 3 });
    await afterHeartbeat(d, dev, prev(), 0);
    assert.deepEqual([log.notes[0].kind, log.notes[0].push], ["pos_sync_review", true]);
  });

  it("is silent after a short blip with a few late records and no alert", async () => {
    const { d, log } = syncDeps();
    await afterHeartbeat(d, dev, prev({ alert_state: "none", backlog_ops: 4 }), 0);
    assert.equal(log.updates.length, 1);
    assert.equal(log.notes.length, 0);
  });

  it("does not notify twice when a second heartbeat arrives together (the reset is conditional)", async () => {
    const { d, log } = syncDeps({ updateDevice: async () => false });
    await afterHeartbeat(d, dev, prev(), 0);
    assert.equal(log.notes.length, 0);
  });
});

describe("afterPush", () => {
  const ops = [{ op_id: "a", occurred_at: new Date(NOW.getTime() - 5 * 3_600_000).toISOString() }, { op_id: "b", occurred_at: new Date(NOW.getTime() - 4 * 3_600_000).toISOString() }];
  const results = [{ op_id: "a", status: "applied", duplicate: false }, { op_id: "b", status: "review", duplicate: false }];

  it("counts a late batch as backlog and starts the outage record, without notifying yet", async () => {
    const { d, log } = syncDeps();
    await afterPush(d, dev, prev({ alert_state: "none", backlog_ops: 0, outage_started_at: null }), ops, results, new Date(NOW.getTime() - 1000));
    assert.equal(log.updates[0].backlog_ops, 2);
    assert.ok(log.updates[0].outage_started_at);
    assert.equal(log.notes.length, 0);
  });

  it("a live sale that was flagged raises a review notification, at most once an hour", async () => {
    const live = [{ op_id: "a", occurred_at: new Date(NOW.getTime() - 2000).toISOString() }];
    const liveRes = [{ op_id: "a", status: "review", duplicate: false }];
    const first = syncDeps({ countIssues: async () => 1 });
    await afterPush(first.d, dev, prev({ alert_state: "none", backlog_ops: 0, outage_started_at: null }), live, liveRes, new Date(NOW.getTime() - 1000));
    assert.equal(first.log.notes.length, 1);
    assert.equal(first.log.notes[0].kind, "pos_sync_review");

    const again = syncDeps({ countIssues: async () => 1 });
    await afterPush(again.d, dev, prev({ alert_state: "none", backlog_ops: 0, outage_started_at: null, review_notified_at: new Date(NOW.getTime() - 10 * 60_000).toISOString() }), live, liveRes, new Date(NOW.getTime() - 1000));
    assert.equal(again.log.notes.length, 0);
  });
});
```

Run: `npx tsx --test src/lib/pos-offline-notify.test.ts` → FAIL (`afterHeartbeat` is not exported).

- [ ] **Step 2: Implement** — append to `src/lib/pos-offline-notify.ts` (add `countBacklog, outageIsOver, reviewDue, reviewText, syncedNote, syncedText, type PrevDevice` to the import from `./pos-offline-alerts`):

```ts
// ─── Heartbeat and push hooks ───────────────────────────────────────

export interface SyncDeps {
  now(): Date;
  /** Open flagged operations (review / rejected) of this till created at or after `sinceIso`. */
  countIssues(deviceId: string, sinceIso: string): Promise<number>;
  /** `where` = columns that must still have these values (a conditional update). False = no row matched or it failed. */
  updateDevice(deviceId: string, patch: Record<string, unknown>, where?: Record<string, unknown>): Promise<boolean>;
  ownerOf(storeId: string): Promise<string | null>;
  notify(n: OutNotification): Promise<boolean>;
}

interface DeviceRef {
  id: string;
  store_id: string;
  name: string;
}

/**
 * Called after a heartbeat was stored. `prev` is the row BEFORE it. When the queue is empty after an alert
 * or a late backlog the outage is over: reset the outage columns (conditionally, so two heartbeats cannot both
 * announce), then say what happened. Never throws.
 */
export async function afterHeartbeat(deps: SyncDeps, device: DeviceRef, prev: PrevDevice, pendingNow: number): Promise<void> {
  try {
    if (!outageIsOver(prev, pendingNow)) return;
    const won = await deps.updateDevice(device.id, { ...OUTAGE_RESET }, { alert_state: prev.alert_state, backlog_ops: prev.backlog_ops });
    if (!won) return;
    const since = prev.outage_started_at ?? new Date(deps.now().getTime() - 24 * 3_600_000).toISOString();
    const issues = await deps.countIssues(device.id, since);
    const note = syncedNote(prev, issues);
    if (!note) return;
    const owner = await deps.ownerOf(device.store_id);
    if (!owner) return;
    const text = note.kind === "pos_sync_review" ? reviewText({ till: device.name, count: issues, synced: prev.backlog_ops }) : syncedText({ till: device.name, count: prev.backlog_ops });
    await deps.notify({ userId: owner, storeId: device.store_id, push: note.push, text, payload: { kind: note.kind, event: note.kind === "pos_offline" ? "synced" : "review", device_id: device.id, till: device.name, records: prev.backlog_ops, review: issues } });
  } catch (e) {
    console.error("[pos offline] after heartbeat", e instanceof Error ? e.message : e);
  }
}

/**
 * Called after a push was applied. A late batch is counted as backlog (the notification waits for the end of
 * the outage). A live batch that produced flagged records notifies the owner, at most once an hour. Never throws.
 */
export async function afterPush(
  deps: SyncDeps,
  device: DeviceRef,
  prev: PrevDevice,
  ops: { op_id: string; occurred_at: string }[],
  results: { op_id: string; status: string; duplicate: boolean }[],
  pushStartedAt: Date
): Promise<void> {
  try {
    const now = deps.now();
    const backlog = countBacklog(ops, results, now);
    if (backlog > 0) {
      await deps.updateDevice(device.id, { backlog_ops: prev.backlog_ops + backlog, outage_started_at: prev.outage_started_at ?? pushStartedAt.toISOString() });
      return;
    }
    if (!results.some((r) => !r.duplicate && (r.status === "review" || r.status === "rejected"))) return;
    if (!reviewDue(prev.review_notified_at, now)) return;
    const issues = await deps.countIssues(device.id, pushStartedAt.toISOString());
    if (issues === 0) return;
    const owner = await deps.ownerOf(device.store_id);
    if (!owner) return;
    await deps.updateDevice(device.id, { review_notified_at: now.toISOString() });
    await deps.notify({
      userId: owner,
      storeId: device.store_id,
      push: true,
      text: reviewText({ till: device.name, count: issues, synced: results.length }),
      payload: { kind: "pos_sync_review", event: "review", device_id: device.id, till: device.name, review: issues },
    });
  } catch (e) {
    console.error("[pos offline] after push", e instanceof Error ? e.message : e);
  }
}

export function liveSyncDeps(): SyncDeps {
  return {
    now: () => new Date(),
    async countIssues(deviceId, sinceIso) {
      const { count, error } = await supabaseAdmin
        .from("pos_sync_issues")
        .select("id", { count: "exact", head: true })
        .eq("device_id", deviceId)
        .is("resolved_at", null)
        .in("severity", ["review", "rejected"])
        .gte("created_at", sinceIso);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
    async updateDevice(deviceId, patch, where) {
      let q = supabaseAdmin.from("pos_devices").update(patch).eq("id", deviceId);
      for (const [k, v] of Object.entries(where ?? {})) q = q.eq(k, v as never);
      const { data, error } = await q.select("id");
      if (error) {
        console.error("[pos offline] update device", error.message);
        return false;
      }
      return (data?.length ?? 0) > 0;
    },
    async ownerOf(storeId) {
      const { data } = await supabaseAdmin.from("stores").select("owner_id").eq("id", storeId).maybeSingle();
      return (data?.owner_id as string | null | undefined) ?? null;
    },
    notify: notifyOwner,
  };
}

/** The outage columns of a till as the hooks need them (before this request changes them). */
export async function loadPrevDevice(deviceId: string): Promise<PrevDevice> {
  const { data } = await supabaseAdmin
    .from("pos_devices")
    .select("alert_state, backlog_ops, outage_started_at, review_notified_at, sms_sent")
    .eq("id", deviceId)
    .maybeSingle();
  return {
    alert_state: isAlertLevel(data?.alert_state) ? (data!.alert_state as AlertLevel) : "none",
    backlog_ops: Number(data?.backlog_ops ?? 0),
    outage_started_at: (data?.outage_started_at as string | null | undefined) ?? null,
    review_notified_at: (data?.review_notified_at as string | null | undefined) ?? null,
    sms_sent: Number(data?.sms_sent ?? 0),
  };
}
```

- [ ] **Step 3: Tests green**

```bash
npx tsx --test src/lib/pos-offline-notify.test.ts
```
Expected: PASS (the earlier `runOfflineCheck` group and the new two).

- [ ] **Step 4: Validators** — `src/validators/pos-sync.ts`, in `posSyncHeartbeatBody`, replace

```ts
    closing: z.boolean().optional().openapi({ description: "true from the beacon sent when the POS window closes" }),
  })
```
with
```ts
    closing: z.boolean().optional().openapi({ description: "true from the beacon sent when the POS window closes" }),
    lang: z.string().max(5).optional().openapi({ description: "The POS language (en | fr | ar); the language of the owner's SMS alerts. Anything else is ignored." }),
  })
```

- [ ] **Step 5: Wire the heartbeat** — `src/routes/pos/sync/index.ts`. Add to the imports:

```ts
import { afterHeartbeat, afterPush, liveSyncDeps, loadPrevDevice } from "../../../lib/pos-offline-notify";
import { heartbeatPatch } from "../../../lib/pos-offline-alerts";
```
In the heartbeat handler replace

```ts
    const now = new Date().toISOString();
    const { error: upErr } = await supabaseAdmin
      .from("pos_devices")
      .update({
        last_seen_at: now,
        pending_count: body.pending,
        oldest_pending_at: body.oldest_pending_at ?? null,
        closed_cleanly: body.closing === true && body.pending === 0,
        ...(body.app_version ? { app_version: body.app_version } : {}),
      })
      .eq("id", device.id);
    if (upErr) console.error("[pos sync] device update", upErr.message);
    return c.json({ server_now: now, limits: offlineLimits(env), device }, 200);
```
with
```ts
    const at = new Date();
    const now = at.toISOString();
    const prev = await loadPrevDevice(device.id);
    const { error: upErr } = await supabaseAdmin.from("pos_devices").update(heartbeatPatch(body, at)).eq("id", device.id);
    if (upErr) console.error("[pos sync] device update", upErr.message);
    // The end of an outage ("Till 2 synced 143 records") is announced after the answer is sent.
    void afterHeartbeat(liveSyncDeps(), { id: device.id, store_id: storeId, name: device.name }, prev, body.pending);
    return c.json({ server_now: now, limits: offlineLimits(env), device }, 200);
```
In the push handler: before `const serverNow = new Date();` add `const prev = await loadPrevDevice(device.id);`, and replace the lines after `runOps(...)`:

```ts
    const now = serverNow.toISOString();
    const { error: upErr } = await supabaseAdmin.from("pos_devices").update({ last_seen_at: now, last_sync_at: now, closed_cleanly: false }).eq("id", device.id);
    if (upErr) console.error("[pos sync] device update", upErr.message);
    return c.json({ server_now: now, results }, 200);
```
with
```ts
    const now = serverNow.toISOString();
    const { error: upErr } = await supabaseAdmin
      .from("pos_devices")
      .update({ last_seen_at: now, last_sync_at: now, closed_cleanly: false, quiet_open_min: 0 })
      .eq("id", device.id);
    if (upErr) console.error("[pos sync] device update", upErr.message);
    void afterPush(liveSyncDeps(), { id: device.id, store_id: storeId, name: device.name }, prev, body.ops, results, serverNow);
    return c.json({ server_now: now, results }, 200);
```
(`pushStartedAt` = `serverNow`, taken before `runOps`, so issues created by this push are `>= serverNow`.)

- [ ] **Step 6: Verify and commit**

```bash
npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): closing beacon + end-of-outage and review notifications from heartbeat/push

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 5: Rescue upload endpoint (SERVER, test first)

**Files:**
- Create: `src/lib/pos-sync-rescue.ts`, `src/lib/pos-sync-rescue.test.ts`
- Modify: `src/lib/pos-sync-store.ts`, `src/validators/pos-sync.ts`, `src/routes/pos/sync/index.ts`

- [ ] **Step 1: The tests** — `src/lib/pos-sync-rescue.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { correctOccurredAt } from "./pos-sync";
import { RESCUE_FORMAT, RESCUE_MAX_OPS, rescueDeviceNow, summarize } from "./pos-sync-rescue";

const SERVER = new Date("2026-12-12T12:00:00.000Z");

describe("rescueDeviceNow", () => {
  it("is the server time when the file carries no skew", () => {
    assert.equal(rescueDeviceNow(SERVER, null), SERVER.toISOString());
    assert.equal(rescueDeviceNow(SERVER, undefined), SERVER.toISOString());
  });
  it("makes correctOccurredAt apply the till's own measured skew, not the age of the file", () => {
    // The till's clock ran 3 days behind Blink's; the sale was made 2 h before the file was written.
    const skew = 3 * 24 * 3_600_000;
    const tillTime = "2026-12-09T08:00:00.000Z"; // what the till's clock said
    const corrected = correctOccurredAt(tillTime, rescueDeviceNow(SERVER, skew), SERVER);
    assert.equal(corrected, "2026-12-12T08:00:00.000Z");
  });
  it("leaves a small skew alone (same tolerance as the live path)", () => {
    const corrected = correctOccurredAt("2026-12-12T09:00:00.000Z", rescueDeviceNow(SERVER, 30_000), SERVER);
    assert.equal(corrected, "2026-12-12T09:00:00.000Z");
  });
  it("never puts a sale in the future", () => {
    const corrected = correctOccurredAt("2026-12-12T13:00:00.000Z", rescueDeviceNow(SERVER, null), SERVER);
    assert.equal(corrected, SERVER.toISOString());
  });
  it("ignores a skew that is not a number", () => {
    assert.equal(rescueDeviceNow(SERVER, Number.NaN), SERVER.toISOString());
  });
});

describe("summarize", () => {
  it("counts each answer once; a known operation counts as duplicate, whatever it was before", () => {
    const s = summarize([
      { op_id: "1", status: "applied", duplicate: false },
      { op_id: "2", status: "applied", duplicate: true },
      { op_id: "3", status: "review", duplicate: false },
      { op_id: "4", status: "rejected", duplicate: false },
      { op_id: "5", status: "retry", duplicate: false },
    ]);
    assert.deepEqual(s, { applied: 1, duplicate: 1, review: 1, rejected: 1, retry: 1 });
  });
});

describe("constants", () => {
  it("name the format the POS writes", () => {
    assert.equal(RESCUE_FORMAT, "blink-pos-rescue");
    assert.ok(RESCUE_MAX_OPS >= 200);
  });
});
```

Run: `npx tsx --test src/lib/pos-sync-rescue.test.ts` → FAIL (module missing).

- [ ] **Step 2: The pure part** — `src/lib/pos-sync-rescue.ts`

```ts
// Blink POS offline — rescue file upload (routes/pos/sync POST /rescue). Pure helpers; the route does the I/O.
import type { OpResult } from "./pos-sync";

export const RESCUE_FORMAT = "blink-pos-rescue";
export const RESCUE_VERSION = 1;
/** Operations per request. The POS slices a bigger file; Vercel caps a request body at 4.5 MB. */
export const RESCUE_MAX_OPS = 500;
export const RESCUE_MAX_BYTES = 4_000_000;

/**
 * The `deviceNow` to give `correctOccurredAt` for a rescue upload. A file is uploaded long after it was written, so
 * `server_now − file_time` would be nonsense; what matters is how far the till's clock was from Blink's when the till
 * last talked to Blink (`skewMs` = Blink minus the till). No skew known = trust the till's dates as written.
 */
export function rescueDeviceNow(serverNow: Date, skewMs: number | null | undefined): string {
  const skew = typeof skewMs === "number" && Number.isFinite(skewMs) ? skewMs : 0;
  return new Date(serverNow.getTime() - skew).toISOString();
}

export interface RescueSummary {
  applied: number;
  duplicate: number;
  review: number;
  rejected: number;
  retry: number;
}

export function summarize(results: Pick<OpResult, "status" | "duplicate">[]): RescueSummary {
  const s: RescueSummary = { applied: 0, duplicate: 0, review: 0, rejected: 0, retry: 0 };
  for (const r of results) {
    if (r.status === "retry") s.retry++;
    else if (r.duplicate) s.duplicate++;
    else if (r.status === "applied") s.applied++;
    else if (r.status === "review") s.review++;
    else s.rejected++;
  }
  return s;
}
```
Run the test again → PASS.

- [ ] **Step 3: Record who delivered it** — `src/lib/pos-sync-store.ts`. Replace

```ts
export function opStore(storeId: string, deviceId: string, actorUserId: string) {
```
with
```ts
export function opStore(storeId: string, deviceId: string, actorUserId: string, rescuedByDeviceId: string | null = null) {
```
and in `claim`, in the object given to `.insert({ ... })`, after `actor_user_id: actorUserId,` add:
```ts
        rescued_by_device_id: rescuedByDeviceId,
```

- [ ] **Step 4: Validators** — `src/validators/pos-sync.ts`. After `PosSyncPushResponse` add:

```ts
export const posSyncRescueBody = z
  .object({
    format: z.literal("blink-pos-rescue"),
    version: z.literal(1),
    file_id: z.string().uuid().openapi({ description: "One per upload run; the slices of one upload share it" }),
    store_id: z.string().uuid().openapi({ description: "The store the file was made for; must be the signed-in store" }),
    device_id: deviceId.openapi({ description: "The till that made the file. Its operations are applied as that till's" }),
    uploader_device_id: z.string().uuid().optional().openapi({ description: "The till the owner is uploading from (audit only)" }),
    clock_skew_ms: z.number().int().min(-30 * 86_400_000).max(30 * 86_400_000).nullable().optional().openapi({
      description: "Blink's clock minus the till's, measured at the till's last heartbeat",
    }),
    ops: z.array(op).min(1).max(RESCUE_MAX_OPS),
  })
  .openapi("PosSyncRescueBody");

export const PosSyncRescueResponse = z
  .object({
    server_now: iso,
    source_device: PosSyncDevice,
    results: z.array(PosSyncOpResult),
    summary: z.object({ applied: z.number().int(), duplicate: z.number().int(), review: z.number().int(), rejected: z.number().int(), retry: z.number().int() }),
  })
  .openapi("PosSyncRescueResponse");
```
and add `import { RESCUE_MAX_OPS } from "../lib/pos-sync-rescue";` beside the existing `SYNC_MAX_OPS` import.

- [ ] **Step 5: The route** — `src/routes/pos/sync/index.ts`. Add to the imports (merge with the existing lines):

```ts
import { bodyLimit } from "hono/body-limit";
import { RESCUE_MAX_BYTES, rescueDeviceNow, summarize } from "../../../lib/pos-sync-rescue";
import { PosSyncRescueResponse, posSyncRescueBody } from "../../../validators/pos-sync";
```
and before `// ─── GET /pos/sync/devices`, add:

```ts
// ─── POST /pos/sync/rescue ───────────────────────────────────────────
// An owner / manager uploads a rescue file made by a till that could not sync (spec §7). The operations go through the
// SAME runOps as a push, as the ORIGINAL till (its receipt numbers, device columns, order, staff), so uploading twice, or
// after the till synced by itself, changes nothing. The uploader is only recorded (rescued_by_device_id, audit table).
app.openapi(
  createRoute({
    method: "post",
    path: "/rescue",
    operationId: "posSyncRescue",
    tags: ["pos"],
    security: bearer,
    middleware: [
      requirePosRole("manager"),
      bodyLimit({ maxSize: RESCUE_MAX_BYTES, onError: (c) => c.json({ error: "This part of the file is too big. Update the POS and try again.", code: "too_large" }, 413) }),
    ] as const,
    request: { body: { ...json(posSyncRescueBody), required: true } },
    responses: { 200: json(PosSyncRescueResponse), 400: errorResponses[400], 401: errorResponses[401], 403: errorResponses[403] },
  }),
  async (c) => {
    const { storeId, staff } = getPos(c);
    const body = c.req.valid("json");
    if (body.store_id !== storeId) {
      return c.json({ error: "This rescue file belongs to another store.", code: "wrong_store" }, 400);
    }
    // The source must be a till of THIS store (retired tills are fine: rescuing a dead till is the point).
    const { data: source } = await supabaseAdmin.from("pos_devices").select("id, code, name, retired_at").eq("id", body.device_id).eq("store_id", storeId).maybeSingle();
    if (!source) return c.json({ error: "This rescue file comes from a till this store does not know.", code: "unknown_device" }, 400);
    let uploaderId: string | null = null;
    if (body.uploader_device_id) {
      const { data: up } = await supabaseAdmin.from("pos_devices").select("id").eq("id", body.uploader_device_id).eq("store_id", storeId).maybeSingle();
      uploaderId = up?.id ?? null;
    }

    const serverNow = new Date();
    const results = await runOps(body.ops, {
      handlers: SYNC_HANDLERS,
      ctx: { storeId, deviceId: source.id, actorUserId: c.get("userId") },
      serverNow,
      deviceNow: rescueDeviceNow(serverNow, body.clock_skew_ms),
      resolveStaff: staffResolver(storeId, staff ? { id: staff.id, role: staff.role } : null),
      ...opStore(storeId, source.id, c.get("userId"), uploaderId),
    });
    const summary = summarize(results);
    const { error: logErr } = await supabaseAdmin.from("pos_rescue_uploads").insert({
      store_id: storeId,
      file_id: body.file_id,
      source_device_id: source.id,
      uploaded_by_device_id: uploaderId,
      uploaded_by_user_id: c.get("userId"),
      uploaded_by_staff_id: staff?.id ?? null,
      ops: body.ops.length,
      applied: summary.applied,
      duplicates: summary.duplicate,
      review: summary.review,
      rejected: summary.rejected,
      retry: summary.retry,
    });
    if (logErr) console.error("[pos sync] rescue log", logErr.message);
    // Flagged records from a rescue are announced like any other (once an hour at most).
    if (summary.review + summary.rejected > 0) void afterRescueReview(liveSyncDeps(), { id: source.id, store_id: storeId, name: source.name }, serverNow);
    return c.json({ server_now: serverNow.toISOString(), source_device: { id: source.id, code: source.code, name: source.name, retired: !!source.retired_at }, results, summary }, 200);
  }
);
```
Also change the import line added in Step 4 of Task 4 usage: this route imports `afterRescueReview` (a rescue is not counted as the source till's own backlog, so it does not use `afterPush`). Add it to `src/lib/pos-offline-notify.ts` (import `reviewText` and `reviewDue` are already there):

```ts
/** Flagged records from a rescue upload: tell the owner (same one-an-hour limit as live pushes). Never throws. */
export async function afterRescueReview(deps: SyncDeps, device: DeviceRef, since: Date): Promise<void> {
  try {
    const { data } = await supabaseAdmin.from("pos_devices").select("review_notified_at").eq("id", device.id).maybeSingle();
    const now = deps.now();
    if (!reviewDue((data?.review_notified_at as string | null | undefined) ?? null, now)) return;
    const issues = await deps.countIssues(device.id, since.toISOString());
    const owner = issues > 0 ? await deps.ownerOf(device.store_id) : null;
    if (!owner) return;
    await deps.updateDevice(device.id, { review_notified_at: now.toISOString() });
    await deps.notify({ userId: owner, storeId: device.store_id, push: true, text: reviewText({ till: device.name, count: issues, synced: issues }), payload: { kind: "pos_sync_review", event: "review", device_id: device.id, till: device.name, review: issues } });
  } catch (e) {
    console.error("[pos offline] after rescue", e instanceof Error ? e.message : e);
  }
}
```
and in `src/routes/pos/sync/index.ts` change the import added in Task 4 to `import { afterHeartbeat, afterPush, afterRescueReview, liveSyncDeps, loadPrevDevice } from "../../../lib/pos-offline-notify";`.

- [ ] **Step 6: Regenerate the spec, verify, commit**

```bash
npm run openapi && npm run typecheck && npm test
git add -A && git commit -m "feat(pos-sync): POST /pos/sync/rescue (rescue file upload through runOps, as the original till)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: `openapi.json` gains `posSyncRescue`; all tests pass.

---

## Task 6: Hardening on the server — two tills, clock skew, repeated batches (SERVER)

**Files:**
- Create: `src/lib/pos-sync-two-tills.test.ts`, `scripts/sql/pos-offline-two-tills-scenarios.sql`

- [ ] **Step 1: The unit tests** — `src/lib/pos-sync-two-tills.test.ts` (no database: one shared fake store, two requests at once)

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runOps, type ClaimResult, type OpOutcome, type RunDeps, type SyncOp } from "./pos-sync";

const SERVER = new Date("2026-12-10T12:00:00.000Z");
const op = (n: number, occurred = "2026-12-10T10:00:00.000Z"): SyncOp => ({ op_id: `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`, seq: n, kind: "t.work", occurred_at: occurred, payload: { n } });

/** One "database" shared by every request, like pos_sync_ops. */
function world() {
  const store = new Map<string, OpOutcome | "processing">();
  const ran: string[] = [];
  const when = new Map<string, string>();
  const make = (deviceId: string, over: { deviceNow?: string; failOn?: number } = {}): RunDeps => ({
    serverNow: SERVER,
    deviceNow: over.deviceNow ?? SERVER.toISOString(),
    ctx: { storeId: "s", deviceId, actorUserId: "u" },
    handlers: {
      "t.work": async (ctx, payload) => {
        const n = (payload as { n: number }).n;
        await new Promise((r) => setTimeout(r, 1 + (n % 3)));
        if (over.failOn === n) throw new Error("database unreachable");
        ran.push(`${deviceId}:${n}`);
        when.set(`${deviceId}:${n}`, ctx.occurredAt);
        return { status: "applied", result: { n } };
      },
    },
    async claim(o): Promise<ClaimResult> {
      const hit = store.get(o.op_id);
      if (hit === undefined) {
        store.set(o.op_id, "processing");
        return { state: "new" };
      }
      return hit === "processing" ? { state: "busy" } : { state: "done", outcome: hit };
    },
    resolveStaff: async () => ({ staffId: null, staffRole: null }),
    async finish(o, outcome) {
      store.set(o.op_id, outcome);
    },
    async release(o) {
      if (store.get(o.op_id) === "processing") store.delete(o.op_id);
    },
  });
  return { make, ran, when, store };
}

describe("two tills pushing at the same time", () => {
  it("each till is applied in its own order, and neither waits for the other", async () => {
    const w = world();
    const a = [op(1), op(2), op(3)];
    const b = [op(11), op(12), op(13)];
    const [ra, rb] = await Promise.all([runOps(a, w.make("A")), runOps(b, w.make("B"))]);
    assert.deepEqual(ra.map((r) => r.status), ["applied", "applied", "applied"]);
    assert.deepEqual(rb.map((r) => r.status), ["applied", "applied", "applied"]);
    assert.deepEqual(w.ran.filter((x) => x.startsWith("A")), ["A:1", "A:2", "A:3"]);
    assert.deepEqual(w.ran.filter((x) => x.startsWith("B")), ["B:11", "B:12", "B:13"]);
  });

  it("a failure on one till (database hiccup) holds back only that till's later operations", async () => {
    const w = world();
    const [ra, rb] = await Promise.all([runOps([op(1), op(2), op(3)], w.make("A", { failOn: 2 })), runOps([op(11), op(12)], w.make("B"))]);
    assert.deepEqual(ra.map((r) => r.status), ["applied", "retry", "retry"]);
    assert.deepEqual(rb.map((r) => r.status), ["applied", "applied"]);
    assert.ok(!w.ran.includes("A:3"), "A's third operation must not run before its second");
  });
});

describe("a batch sent again (the tab was killed before the answer arrived)", () => {
  it("runs each handler once and answers 'duplicate' with the stored result", async () => {
    const w = world();
    const batch = [op(1), op(2), op(3)];
    const first = await runOps(batch, w.make("A"));
    const again = await runOps(batch, w.make("A"));
    assert.deepEqual(first.map((r) => r.duplicate), [false, false, false]);
    assert.deepEqual(again.map((r) => [r.status, r.duplicate]), [["applied", true], ["applied", true], ["applied", true]]);
    assert.equal(w.ran.length, 3);
  });

  it("two copies of the same batch arriving together do not run anything twice", async () => {
    const w = world();
    const batch = [op(1), op(2)];
    await Promise.all([runOps(batch, w.make("A")), runOps(batch, w.make("A"))]);
    const third = await runOps(batch, w.make("A"));
    assert.deepEqual(third.map((r) => r.duplicate), [true, true]);
    assert.deepEqual(w.ran.sort(), ["A:1", "A:2"]);
  });

  it("a rescue upload of operations the till already synced changes nothing", async () => {
    const w = world();
    await runOps([op(1), op(2)], w.make("A"));
    const rescue = await runOps([op(1), op(2), op(3)], w.make("A")); // the file also holds a third, never synced
    assert.deepEqual(rescue.map((r) => r.duplicate), [true, true, false]);
    assert.equal(w.ran.length, 3);
  });
});

describe("a till with a wrong clock", () => {
  it("a till three days behind still puts its sale two hours before 'now'", async () => {
    const w = world();
    const skew = 3 * 24 * 3_600_000;
    const tillNow = new Date(SERVER.getTime() - skew).toISOString();
    const tillSaid = new Date(SERVER.getTime() - skew - 2 * 3_600_000).toISOString();
    await runOps([op(1, tillSaid)], w.make("A", { deviceNow: tillNow }));
    assert.equal(w.when.get("A:1"), new Date(SERVER.getTime() - 2 * 3_600_000).toISOString());
  });

  it("a till two days ahead is pulled back, never into the future", async () => {
    const w = world();
    const tillNow = new Date(SERVER.getTime() + 2 * 86_400_000).toISOString();
    const tillSaid = new Date(SERVER.getTime() + 2 * 86_400_000 - 3_600_000).toISOString();
    await runOps([op(1, tillSaid)], w.make("A", { deviceNow: tillNow }));
    assert.equal(w.when.get("A:1"), new Date(SERVER.getTime() - 3_600_000).toISOString());
  });

  it("two tills with different clock errors both land on the right day", async () => {
    const w = world();
    const behind = new Date(SERVER.getTime() - 86_400_000).toISOString();
    await Promise.all([
      runOps([op(1, new Date(SERVER.getTime() - 86_400_000 - 1_800_000).toISOString())], w.make("A", { deviceNow: behind })),
      runOps([op(11, new Date(SERVER.getTime() - 1_800_000).toISOString())], w.make("B")),
    ]);
    assert.equal(w.when.get("A:1"), w.when.get("B:11"));
  });
});
```

- [ ] **Step 2: Run** — these exercise existing code, so they should pass at once; any failure is a real bug in `runOps` and must be fixed in `pos-sync.ts`, not in the test.

```bash
npx tsx --test src/lib/pos-sync-two-tills.test.ts
```
Expected: PASS (8 tests). If "two copies of the same batch" is flaky, the cause is the `busy` path: `runOps` returns `retry` for the loser, so the third run is what proves nothing ran twice.

- [ ] **Step 3: The SQL scenarios** — `scripts/sql/pos-offline-two-tills-scenarios.sql` (`pos_complete_sale_offline` itself, with two registered tills selling the same product)

```sql
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users (id) VALUES ('a5000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO users (id) VALUES ('a5000000-0000-0000-0000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO stores (id, owner_id, name) VALUES ('b5000000-0000-0000-0000-000000000001', 'a5000000-0000-0000-0000-000000000001', 'Two tills shop');
INSERT INTO store_products (id, store_id, title, price, pos_price, stock, sale_unit) VALUES
  ('c5000000-0000-0000-0000-000000000001', 'b5000000-0000-0000-0000-000000000001', 'Milk', 120, 110, 3, 'each');
SELECT pos_device_register('b5000000-0000-0000-0000-000000000001', 'e5000000-0000-0000-0000-000000000001', 'till one', NULL);
SELECT pos_device_register('b5000000-0000-0000-0000-000000000001', 'e5000000-0000-0000-0000-000000000002', 'till two', NULL);

CREATE TEMP TABLE r (name text, v jsonb);
CREATE FUNCTION pg_temp.sale(p_device uuid, p_id uuid, p_at timestamptz, p_receipt text, p_qty numeric)
RETURNS jsonb LANGUAGE sql AS $$
  SELECT pos_complete_sale_offline('b5000000-0000-0000-0000-000000000001', NULL, 'a5000000-0000-0000-0000-000000000001',
    p_device, p_id, p_at, p_receipt,
    jsonb_build_array(jsonb_build_object('product_id', 'c5000000-0000-0000-0000-000000000001', 'quantity', p_qty, 'price', 110, 'title', 'Milk')),
    'cash', NULL, NULL, 0, NULL)
$$;
CREATE FUNCTION pg_temp.ok(label text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF cond IS NOT TRUE THEN RAISE EXCEPTION 'SCENARIO FAILED: %', label; END IF; RAISE NOTICE 'ok: %', label; END $$;

-- 1. The two tills got different codes, so their receipt numbers cannot collide.
SELECT pg_temp.ok('codes 1 and 2', (SELECT array_agg(code ORDER BY code) = ARRAY[1, 2] FROM pos_devices WHERE store_id = 'b5000000-0000-0000-0000-000000000001'));

-- 2. Both tills, cut off from each other, sell 2 of the last 3 units. Each sale is recorded; stock ends at -1 (oversell is allowed).
INSERT INTO r SELECT 't1', pg_temp.sale('e5000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000001', now() - interval '5 hours', '1-000001', 2);
INSERT INTO r SELECT 't2', pg_temp.sale('e5000000-0000-0000-0000-000000000002', 'f5000000-0000-0000-0000-000000000002', now() - interval '4 hours', '2-000001', 2);
SELECT pg_temp.ok('stock 3 -> -1', (SELECT stock = -1 FROM store_products WHERE id = 'c5000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('two sales, two receipts, own devices', (SELECT count(*) = 2 AND count(DISTINCT receipt_no) = 2
  AND count(*) FILTER (WHERE receipt_no = '1-000001' AND device_id = 'e5000000-0000-0000-0000-000000000001') = 1
  AND count(*) FILTER (WHERE receipt_no = '2-000001' AND device_id = 'e5000000-0000-0000-0000-000000000002') = 1
  FROM pos_sales WHERE store_id = 'b5000000-0000-0000-0000-000000000001'));
SELECT pg_temp.ok('neither was renumbered', (SELECT NOT (v->>'renumbered')::boolean FROM r WHERE name = 't1') AND (SELECT NOT (v->>'renumbered')::boolean FROM r WHERE name = 't2'));
SELECT pg_temp.ok('the second till is told it sold past zero', (SELECT jsonb_array_length(v->'warnings') = 1 FROM r WHERE name = 't2'));

-- 3. Times are kept as the tills reported them (already corrected for a wrong clock by the server before the call).
SELECT pg_temp.ok('sale dates kept', (SELECT bool_and(CASE id
    WHEN 'f5000000-0000-0000-0000-000000000001' THEN sale_date < now() - interval '4 hours 50 minutes'
    ELSE sale_date < now() - interval '3 hours 50 minutes' AND sale_date > now() - interval '4 hours 10 minutes' END) FROM pos_sales WHERE store_id = 'b5000000-0000-0000-0000-000000000001'));

-- 4. A rescue file for till two arrives after till two had synced by itself: the same sale id is a duplicate, nothing moves.
INSERT INTO r SELECT 't2again', pg_temp.sale('e5000000-0000-0000-0000-000000000002', 'f5000000-0000-0000-0000-000000000002', now() - interval '4 hours', '2-000001', 2);
SELECT pg_temp.ok('duplicate answered', (SELECT (v->>'duplicate')::boolean FROM r WHERE name = 't2again'));
SELECT pg_temp.ok('stock still -1, still two sales', (SELECT stock = -1 FROM store_products WHERE id = 'c5000000-0000-0000-0000-000000000001')
  AND (SELECT count(*) = 2 FROM pos_sales WHERE store_id = 'b5000000-0000-0000-0000-000000000001'));

-- 5. A sale from five days ago (a till that was cut off that long) is kept at its own date.
INSERT INTO r SELECT 't1old', pg_temp.sale('e5000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000003', now() - interval '5 days', '1-000002', 1);
SELECT pg_temp.ok('old sale dated 5 days ago', (SELECT sale_date < now() - interval '4 days 23 hours' FROM pos_sales WHERE id = 'f5000000-0000-0000-0000-000000000003'));
ROLLBACK;
```

- [ ] **Step 4: Run it on the scratch database**

```bash
scripts/scratch-db.sh psql -f scripts/sql/pos-offline-two-tills-scenarios.sql
```
Expected: 9 lines `NOTICE: ok: …`, no error. If the column or JSON key names differ from what the real function returns (`warnings`, `renumbered`, `duplicate`), copy them from `scripts/sql/pos-offline-sale-scenarios.sql`, which tests the same keys.

- [ ] **Step 5: Commit**

```bash
npm test
git add -A && git commit -m "test(pos-sync): two tills, clock skew, repeated batches (unit + scratch SQL)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```


---

## Task 7: The offline-age state machine (POS, pure, test first)

**Files:**
- Create: `src/lib/offline/offline-state.ts`, `src/lib/offline/__tests__/offline-state.test.ts`

- [ ] **Step 1: The tests** — `src/lib/offline/__tests__/offline-state.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { DEFAULT_LIMITS, MANY_WAITING, effectiveNowMs, offlineView, sanitizeLimits, splitDuration } from "@/lib/offline/offline-state";

const T0 = Date.parse("2026-12-10T08:00:00.000Z");
const H = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const view = (hoursSince: number, over: Partial<Parameters<typeof offlineView>[0]> = {}) =>
  offlineView({ lastSyncAt: iso(T0), clockSeenAt: null, now: new Date(T0 + hoursSince * H), limits: DEFAULT_LIMITS, pending: 0, online: false, ...over });

describe("offlineView phases", () => {
  it("is synced when online and fresh, offline when the last round could not reach Blink", () => {
    expect(view(0.01, { online: true }).phase).toBe("synced");
    expect(view(0.01, { online: false }).phase).toBe("offline");
    expect(view(11.99).phase).toBe("offline");
  });
  it("warns from 12 h", () => {
    expect(view(12).phase).toBe("warning");
    expect(view(12).hours).toBe(12);
    expect(view(59.99).phase).toBe("warning");
  });
  it("gives the last warning from 60 h, with the time left", () => {
    const v = view(60);
    expect(v.phase).toBe("last_warning");
    expect(v.blocksInMs).toBe(12 * H);
    expect(view(71.99).phase).toBe("last_warning");
  });
  it("blocks from 72 h", () => {
    const v = view(72);
    expect(v.phase).toBe("blocked");
    expect(v.blocksInMs).toBe(0);
    expect(view(500).phase).toBe("blocked");
  });
  it("an online till that has not completed a sync for 13 h is still in the warning phase", () => {
    expect(view(13, { online: true }).phase).toBe("warning");
  });
  it("uses the server limits", () => {
    const limits = { warn_h: 2, block_h: 20 };
    expect(view(1.9, { limits }).phase).toBe("offline");
    expect(view(2, { limits }).phase).toBe("warning");
    expect(view(8, { limits }).phase).toBe("last_warning");
    expect(view(20, { limits }).phase).toBe("blocked");
  });
  it("falls back to 12 / 72 for missing or inconsistent limits", () => {
    expect(sanitizeLimits(null)).toEqual(DEFAULT_LIMITS);
    expect(sanitizeLimits({ warn_h: 10, block_h: 5 })).toEqual(DEFAULT_LIMITS);
    expect(view(13, { limits: { warn_h: 0, block_h: 0 } }).phase).toBe("warning");
  });
  it("a till that never synced has no age and is never blocked", () => {
    expect(view(1000, { lastSyncAt: null }).phase).toBe("offline");
    expect(view(1000, { lastSyncAt: null, online: true }).phase).toBe("synced");
    expect(view(1000, { lastSyncAt: "garbage" }).blocksInMs).toBeNull();
  });
});

describe("the PC clock set back", () => {
  it("uses the larger of the clock and the last time seen", () => {
    // The till saw T0 + 30 h, then somebody set the PC date back to T0 + 1 h.
    const v = view(1, { clockSeenAt: iso(T0 + 30 * H) });
    expect(v.ageMs).toBe(30 * H);
    expect(v.phase).toBe("warning");
  });
  it("cannot reset a blocked till", () => {
    expect(view(0, { clockSeenAt: iso(T0 + 80 * H) }).phase).toBe("blocked");
  });
  it("never produces a negative age when the clock is before the last sync", () => {
    expect(view(-5).ageMs).toBe(0);
  });
  it("effectiveNowMs ignores an unreadable reading", () => {
    expect(effectiveNowMs(new Date(T0), "nope")).toBe(T0);
    expect(effectiveNowMs(new Date(T0), null)).toBe(T0);
  });
});

describe("many waiting", () => {
  it("flags 500 waiting operations whatever the age, and does not block", () => {
    expect(view(0.1, { pending: MANY_WAITING - 1 }).manyWaiting).toBe(false);
    const v = view(0.1, { pending: MANY_WAITING });
    expect(v.manyWaiting).toBe(true);
    expect(v.phase).toBe("offline");
  });
});

describe("splitDuration", () => {
  it("rounds up to whole minutes", () => {
    expect(splitDuration(11 * H + 20 * 60_000)).toEqual({ hours: 11, minutes: 20 });
    expect(splitDuration(59_000)).toEqual({ hours: 0, minutes: 1 });
    expect(splitDuration(-5)).toEqual({ hours: 0, minutes: 0 });
  });
});
```

- [ ] **Step 2: Run, watch it fail**

```bash
cd ~/safwanPos-wt/pos-offline && npx vitest run src/lib/offline/__tests__/offline-state.test.ts
```
Expected: FAIL (module not found).

- [ ] **Step 3: The module** — `src/lib/offline/offline-state.ts`

```ts
import type { SyncLimits } from "@/lib/offline/types";

/** What the till uses until the first heartbeat has brought the server's limits (spec §7). */
export const DEFAULT_LIMITS: SyncLimits = { warn_h: 12, block_h: 72 };
/** The last warning starts this long before the block. */
export const LAST_WARNING_BEFORE_BLOCK_H = 12;
/** A warning (never a block) at this many waiting operations. */
export const MANY_WAITING = 500;
const HOUR_MS = 3_600_000;

export type OfflinePhase = "synced" | "offline" | "warning" | "last_warning" | "blocked";

export interface OfflineInput {
  /** ISO of the last completed sync round; null = never synced. */
  lastSyncAt: string | null;
  /** The latest clock reading ever kept on this PC (ISO); only moves forward. */
  clockSeenAt: string | null;
  now: Date;
  limits?: SyncLimits | null;
  pending: number;
  /** The last round reached Blink. */
  online: boolean;
}

export interface OfflineView {
  phase: OfflinePhase;
  ageMs: number;
  /** Whole hours offline. */
  hours: number;
  limits: SyncLimits;
  /** Time left before new records are refused; null when the till never synced. */
  blocksInMs: number | null;
  manyWaiting: boolean;
}

export const OFFLINE_IDLE: OfflineView = { phase: "synced", ageMs: 0, hours: 0, limits: DEFAULT_LIMITS, blocksInMs: null, manyWaiting: false };

/** The larger of the PC clock and the last time seen: setting the date back cannot shorten an outage. */
export function effectiveNowMs(now: Date, clockSeenAt: string | null): number {
  const seen = clockSeenAt ? Date.parse(clockSeenAt) : NaN;
  return Math.max(now.getTime(), Number.isNaN(seen) ? 0 : seen);
}

export function sanitizeLimits(l?: SyncLimits | null): SyncLimits {
  return l && Number.isFinite(l.warn_h) && Number.isFinite(l.block_h) && l.warn_h > 0 && l.block_h > l.warn_h ? l : DEFAULT_LIMITS;
}

export function offlineView(i: OfflineInput): OfflineView {
  const limits = sanitizeLimits(i.limits);
  const manyWaiting = i.pending >= MANY_WAITING;
  const synced = i.lastSyncAt ? Date.parse(i.lastSyncAt) : NaN;
  if (Number.isNaN(synced)) return { ...OFFLINE_IDLE, phase: i.online ? "synced" : "offline", limits, manyWaiting };

  const ageMs = Math.max(0, effectiveNowMs(i.now, i.clockSeenAt) - synced);
  const warn = limits.warn_h * HOUR_MS;
  const block = limits.block_h * HOUR_MS;
  const last = Math.max(warn, block - LAST_WARNING_BEFORE_BLOCK_H * HOUR_MS);
  const phase: OfflinePhase = ageMs >= block ? "blocked" : ageMs >= last ? "last_warning" : ageMs >= warn ? "warning" : i.online ? "synced" : "offline";
  return { phase, ageMs, hours: Math.floor(ageMs / HOUR_MS), limits, blocksInMs: Math.max(0, block - ageMs), manyWaiting };
}

/** 11 h 20 min left -> { hours: 11, minutes: 20 }; rounded up, so the countdown never shows 0 while time is left. */
export function splitDuration(ms: number): { hours: number; minutes: number } {
  const total = Math.max(0, Math.ceil(ms / 60_000));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}
```

- [ ] **Step 4: Run, expect green; commit**

```bash
npx vitest run src/lib/offline/__tests__/offline-state.test.ts && npm run typecheck
git add -A && git commit -m "feat(offline): offline-age state machine (12 h / 60 h / 72 h, clock set back, 500 waiting)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 8: The one place that refuses new work; clock, skew and language in the engine (POS, test first)

**Files:**
- Create: `src/lib/offline/offline-guard.ts`, `src/lib/offline/__tests__/offline-guard.test.ts`
- Modify: `src/lib/offline/outbox.ts`, `src/lib/offline/engine.ts`, `src/lib/offline/types.ts`, `src/lib/offline/__tests__/engine.test.ts`

- [ ] **Step 1: The tests** — `src/lib/offline/__tests__/offline-guard.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, getMeta, setMeta } from "@/lib/offline/db";
import { OfflineBlockedError, isOfflineBlocked, ratchetClock } from "@/lib/offline/offline-guard";
import { enqueue, pendingCount } from "@/lib/offline/outbox";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`guard-${++n}`);
});
const T0 = Date.parse("2026-12-10T08:00:00.000Z");
const H = 3_600_000;
const at = (h: number) => () => new Date(T0 + h * H);
const syncedAtT0 = async () => setMeta(db, "lastSyncAt", new Date(T0).toISOString());

describe("enqueue guard", () => {
  it("accepts work before 72 h, even in the warning bands", async () => {
    await syncedAtT0();
    for (const h of [0, 13, 61, 71.9]) await enqueue(db, { kind: "sync.ping", payload: h }, at(h));
    expect(await pendingCount(db)).toBe(4);
  });

  it("refuses at 72 h with a recognisable error and stores nothing", async () => {
    await syncedAtT0();
    await expect(enqueue(db, { kind: "sync.ping", payload: 1, apply: async () => { await db.staff.put({ id: "s", name: "x", role: "cashier", is_active: true, updated_at: "x" }); } }, at(72))).rejects.toBeInstanceOf(OfflineBlockedError);
    expect(await pendingCount(db)).toBe(0);
    expect(await db.staff.count()).toBe(0);
    expect(await getMeta(db, "seq")).toBeUndefined();
  });

  it("uses the limits the server sent", async () => {
    await syncedAtT0();
    await setMeta(db, "limits", { warn_h: 1, block_h: 5 });
    await expect(enqueue(db, { kind: "sync.ping", payload: 1 }, at(5))).rejects.toThrow("offline_blocked");
  });

  it("does not block a till that never synced", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 }, at(1000));
    expect(await pendingCount(db)).toBe(1);
  });

  it("a refusal inside a bigger transaction rolls the whole thing back (no receipt number is used)", async () => {
    await syncedAtT0();
    await expect(
      db.transaction("rw", db.tables, async () => {
        await setMeta(db, "receiptSeq", 7);
        await enqueue(db, { kind: "sale.create", payload: {} }, at(80));
      })
    ).rejects.toBeInstanceOf(OfflineBlockedError);
    expect(await getMeta(db, "receiptSeq")).toBeUndefined();
  });

  it("setting the PC clock back does not unblock", async () => {
    await syncedAtT0();
    await ratchetClock(db, new Date(T0 + 80 * H));
    await expect(enqueue(db, { kind: "sync.ping", payload: 1 }, at(1))).rejects.toBeInstanceOf(OfflineBlockedError);
  });

  it("only moves the kept clock forward", async () => {
    await ratchetClock(db, new Date(T0 + 5 * H));
    await ratchetClock(db, new Date(T0 + 2 * H));
    expect(await getMeta(db, "clockSeenAt")).toBe(new Date(T0 + 5 * H).toISOString());
  });

  it("isOfflineBlocked recognises the error by class or message", () => {
    expect(isOfflineBlocked(new OfflineBlockedError(72, 72))).toBe(true);
    expect(isOfflineBlocked(new Error("offline_blocked"))).toBe(true);
    expect(isOfflineBlocked(new Error("other"))).toBe(false);
  });
});
```

- [ ] **Step 2: Run, watch it fail** — `npx vitest run src/lib/offline/__tests__/offline-guard.test.ts` → module not found.

- [ ] **Step 3: The guard** — `src/lib/offline/offline-guard.ts`

```ts
import { getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import { effectiveNowMs, offlineView } from "@/lib/offline/offline-state";
import type { SyncLimits } from "@/lib/offline/types";

/** Thrown by `enqueue` when the till has been offline for the block limit. `message` is the code, so screens can map it. */
export class OfflineBlockedError extends Error {
  readonly code = "offline_blocked";
  constructor(
    readonly hours: number,
    readonly limitH: number
  ) {
    super("offline_blocked");
    this.name = "OfflineBlockedError";
  }
}

export const isOfflineBlocked = (e: unknown): boolean => e instanceof OfflineBlockedError || (e instanceof Error && e.message === "offline_blocked");

/** Keep the latest clock reading ever seen (never lower it). Returns the effective "now" in ms. */
export async function ratchetClock(db: PosLocalDb, now: Date): Promise<number> {
  const seen = (await getMeta<string>(db, "clockSeenAt")) ?? null;
  const eff = effectiveNowMs(now, seen);
  if (!seen || eff > Date.parse(seen)) await setMeta(db, "clockSeenAt", new Date(eff).toISOString());
  return eff;
}

export async function readClockMeta(db: PosLocalDb) {
  return {
    lastSyncAt: (await getMeta<string>(db, "lastSyncAt")) ?? null,
    clockSeenAt: (await getMeta<string>(db, "clockSeenAt")) ?? null,
    limits: (await getMeta<SyncLimits>(db, "limits")) ?? null,
  };
}

/** Call inside the `enqueue` transaction. Throws `OfflineBlockedError` once the till is in the blocked phase. */
export async function assertWritable(db: PosLocalDb, now: Date): Promise<void> {
  const eff = await ratchetClock(db, now);
  const view = offlineView({ ...(await readClockMeta(db)), now: new Date(eff), pending: 0, online: false });
  if (view.phase === "blocked") throw new OfflineBlockedError(view.hours, view.limits.block_h);
}
```

- [ ] **Step 4: Guard in `enqueue`** — `src/lib/offline/outbox.ts`. Add `import { assertWritable } from "@/lib/offline/offline-guard";`. Replace

```ts
  return db.transaction("rw", db.tables, async () => {
    const seq = ((await getMeta<number>(db, "seq")) ?? 0) + 1;
```
with
```ts
  return db.transaction("rw", db.tables, async () => {
    // The single place where a till that has been offline too long stops taking new work (spec §7).
    await assertWritable(db, now());
    const seq = ((await getMeta<number>(db, "seq")) ?? 0) + 1;
```

- [ ] **Step 5: Engine** — `src/lib/offline/types.ts`, in `BeatBody` after `closing?: boolean;` add `lang?: string;`. `src/lib/offline/engine.ts`:
  1. import `import { ratchetClock } from "@/lib/offline/offline-guard";`
  2. constructor options: replace `private readonly opts: { now?: () => Date; appVersion?: string } = {}` with `private readonly opts: { now?: () => Date; appVersion?: string; lang?: () => string | undefined } = {}`.
  3. after `const deviceId = await getDeviceId(this.db);` add `await ratchetClock(this.db, this.now());`
  4. in the `beat({...})` call, after `app_version: this.opts.appVersion,` add `lang: this.opts.lang?.(),`
  5. after `await setMeta(this.db, "lastContactAt", this.now().toISOString());` add
```ts
      // How far the PC clock is from Blink's: a rescue file carries it so the server can date its records correctly.
      const skew = Date.parse(beat.server_now) - this.now().getTime();
      if (!Number.isNaN(skew)) await setMeta(this.db, "clockSkewMs", skew);
```
  6. replace
```ts
      const lastSyncAt = this.now().toISOString();
      await setMeta(this.db, "lastSyncAt", lastSyncAt);
```
with
```ts
      // The later of the clock and the last time seen: a clock set back during the outage must not make it look shorter.
      const lastSyncAt = new Date(await ratchetClock(this.db, this.now())).toISOString();
      await setMeta(this.db, "lastSyncAt", lastSyncAt);
```

- [ ] **Step 6: Engine tests** — append to `src/lib/offline/__tests__/engine.test.ts` (inside the `describe("sync engine", ...)` block):

```ts
  it("keeps the later of the clock and the last time seen as the sync time", async () => {
    await setMeta(db, "clockSeenAt", "2026-12-09T00:00:00.000Z");
    const state = await new SyncEngine(db, transport(), { now: () => new Date("2026-12-06T10:00:00.000Z") }).syncOnce();
    expect(state.lastSyncAt).toBe("2026-12-09T00:00:00.000Z");
  });

  it("remembers how far the PC clock is from Blink's, and sends the POS language", async () => {
    const bodies: unknown[] = [];
    const t = transport({ beat: async (b) => (bodies.push(b), { ...beatOk, server_now: "2026-12-06T10:05:00.000Z" }) });
    await new SyncEngine(db, t, { now: () => new Date("2026-12-06T10:00:00.000Z"), lang: () => "ar" }).syncOnce();
    expect(await getMeta(db, "clockSkewMs")).toBe(5 * 60_000);
    expect((bodies[0] as { lang: string }).lang).toBe("ar");
  });
```
and add `setMeta` to the `@/lib/offline/db` import in that file.

- [ ] **Step 7: Run everything, commit**

```bash
npx vitest run && npm run typecheck
git add -A && git commit -m "feat(offline): enqueue refuses new work at 72 h (one place); engine keeps clock high-water, skew and language

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: all green. Existing `record-sale` tests keep passing (no `lastSyncAt` meta = never blocked).

---

## Task 9: Texts in three languages (POS)

**Files:** Modify `src/locales/{en,fr,ar}/sync.json`, `src/locales/{en,fr,ar}/stats.json`.

- [ ] **Step 1: `sync.json`** — before the closing `}` of each file add a comma after the last entry and these keys.

**en**
```json
    "sync.duration": "{{hours}} h {{minutes}} min",
    "sync.pill.warning": "Offline {{hours}} h · {{count}} waiting",
    "sync.pill.last_warning": "Stops in {{time}}",
    "sync.pill.blocked": "Blocked · sync needed",
    "sync.banner.warning_title": "Offline for {{hours}} h",
    "sync.banner.warning_body": "Records saved only on this PC: {{count}}. Connect to the internet to send them. Prices and stock may be out of date.",
    "sync.banner.warning_body_none": "Nothing is waiting, but prices and stock on this PC are getting old. Connect to the internet.",
    "sync.banner.last_title": "Selling stops in {{time}}",
    "sync.banner.last_body": "This till has been offline for {{hours}} h. New sales are refused at {{limit}} h unless it syncs. Records saved only on this PC: {{count}}.",
    "sync.banner.blocked_title": "New sales are stopped on this till",
    "sync.banner.blocked_body": "Offline for {{hours}} h (limit {{limit}} h). You can still look at everything and reprint receipts. Connect to the internet and press Try to sync. Records saved only on this PC: {{count}}.",
    "sync.banner.many_title": "Many records are waiting",
    "sync.banner.many_body": "Records saved only on this PC: {{count}}. Connect to the internet soon.",
    "sync.banner.try_sync": "Try to sync",
    "sync.banner.trying": "Trying…",
    "sync.banner.still_offline": "Still no connection to Blink.",
    "sync.banner.open_sync": "Open Sync",
    "sync.blocked.error": "This till has been offline too long and cannot record new work. Connect to the internet and sync first.",
    "sync.rescue.download": "Download rescue file",
    "sync.rescue.download_hint": "Saves every waiting record on this PC as one file. An owner can upload it from any connected till.",
    "sync.rescue.downloaded": "Rescue file saved ({{count}} records).",
    "sync.rescue.nothing": "Nothing is waiting, so there is nothing to rescue.",
    "sync.rescue.failed": "The rescue file could not be created.",
    "sync.rescue.upload_title": "Upload a rescue file",
    "sync.rescue.upload_hint": "Choose a file saved from another till. Records Blink already has are skipped, so uploading twice is safe.",
    "sync.rescue.choose": "Choose file",
    "sync.rescue.uploading": "Uploading {{done}} of {{total}}…",
    "sync.rescue.done": "Done. New: {{applied}}. Already had: {{duplicate}}. To review: {{review}}. Refused: {{rejected}}.",
    "sync.rescue.incomplete": "Stopped early because the server asked to try again. Upload the same file again to continue.",
    "sync.rescue.error.not_json": "This is not a rescue file.",
    "sync.rescue.error.wrong_format": "This is not a Blink rescue file.",
    "sync.rescue.error.newer_version": "This file was made by a newer version of Blink POS. Update this POS first.",
    "sync.rescue.error.wrong_store": "This file belongs to another store.",
    "sync.rescue.error.empty": "This file has no records.",
    "sync.rescue.error.damaged": "This file is damaged or incomplete.",
    "sync.rescue.error.unknown_device": "Blink does not know the till that made this file.",
    "sync.rescue.error.offline": "No connection. Try again when the internet is back.",
    "sync.rescue.error.auth": "You are signed out. Sign in again and retry.",
    "sync.rescue.error.denied": "Only the owner or a manager can upload a rescue file.",
    "sync.rescue.error.too_large": "A part of the file is too big for the server.",
    "sync.rescue.error.server": "The server could not accept the file."
```
**fr**
```json
    "sync.duration": "{{hours}} h {{minutes}} min",
    "sync.pill.warning": "Hors ligne {{hours}} h · {{count}} en attente",
    "sync.pill.last_warning": "Arrêt dans {{time}}",
    "sync.pill.blocked": "Bloquée · synchronisation requise",
    "sync.banner.warning_title": "Hors ligne depuis {{hours}} h",
    "sync.banner.warning_body": "Enregistrements sauvegardés uniquement sur ce PC : {{count}}. Connectez-vous à internet pour les envoyer. Les prix et le stock peuvent être périmés.",
    "sync.banner.warning_body_none": "Rien n'est en attente, mais les prix et le stock de ce PC vieillissent. Connectez-vous à internet.",
    "sync.banner.last_title": "La vente s'arrête dans {{time}}",
    "sync.banner.last_body": "Cette caisse est hors ligne depuis {{hours}} h. Les nouvelles ventes seront refusées à {{limit}} h si elle ne se synchronise pas. Enregistrements sauvegardés uniquement sur ce PC : {{count}}.",
    "sync.banner.blocked_title": "Les nouvelles ventes sont arrêtées sur cette caisse",
    "sync.banner.blocked_body": "Hors ligne depuis {{hours}} h (limite {{limit}} h). Vous pouvez tout consulter et réimprimer les tickets. Connectez-vous à internet et appuyez sur Essayer de synchroniser. Enregistrements sauvegardés uniquement sur ce PC : {{count}}.",
    "sync.banner.many_title": "Beaucoup d'enregistrements en attente",
    "sync.banner.many_body": "Enregistrements sauvegardés uniquement sur ce PC : {{count}}. Connectez-vous bientôt à internet.",
    "sync.banner.try_sync": "Essayer de synchroniser",
    "sync.banner.trying": "Essai en cours…",
    "sync.banner.still_offline": "Toujours pas de connexion à Blink.",
    "sync.banner.open_sync": "Ouvrir Synchronisation",
    "sync.blocked.error": "Cette caisse est hors ligne depuis trop longtemps et ne peut plus enregistrer. Connectez-vous à internet et synchronisez d'abord.",
    "sync.rescue.download": "Télécharger le fichier de secours",
    "sync.rescue.download_hint": "Enregistre tous les enregistrements en attente de ce PC dans un seul fichier. Le propriétaire peut l'envoyer depuis n'importe quelle caisse connectée.",
    "sync.rescue.downloaded": "Fichier de secours enregistré ({{count}} enregistrements).",
    "sync.rescue.nothing": "Rien n'est en attente, il n'y a rien à sauver.",
    "sync.rescue.failed": "Le fichier de secours n'a pas pu être créé.",
    "sync.rescue.upload_title": "Envoyer un fichier de secours",
    "sync.rescue.upload_hint": "Choisissez un fichier enregistré depuis une autre caisse. Ce que Blink a déjà est ignoré : l'envoyer deux fois est sans risque.",
    "sync.rescue.choose": "Choisir un fichier",
    "sync.rescue.uploading": "Envoi {{done}} sur {{total}}…",
    "sync.rescue.done": "Terminé. Nouveaux : {{applied}}. Déjà reçus : {{duplicate}}. À vérifier : {{review}}. Refusés : {{rejected}}.",
    "sync.rescue.incomplete": "Arrêté en route car le serveur a demandé de réessayer. Envoyez le même fichier à nouveau pour continuer.",
    "sync.rescue.error.not_json": "Ce n'est pas un fichier de secours.",
    "sync.rescue.error.wrong_format": "Ce n'est pas un fichier de secours Blink.",
    "sync.rescue.error.newer_version": "Ce fichier vient d'une version plus récente de Blink POS. Mettez d'abord ce POS à jour.",
    "sync.rescue.error.wrong_store": "Ce fichier appartient à un autre magasin.",
    "sync.rescue.error.empty": "Ce fichier ne contient aucun enregistrement.",
    "sync.rescue.error.damaged": "Ce fichier est abîmé ou incomplet.",
    "sync.rescue.error.unknown_device": "Blink ne connaît pas la caisse qui a créé ce fichier.",
    "sync.rescue.error.offline": "Pas de connexion. Réessayez au retour d'internet.",
    "sync.rescue.error.auth": "Vous êtes déconnecté. Reconnectez-vous et réessayez.",
    "sync.rescue.error.denied": "Seuls le propriétaire ou un gérant peuvent envoyer un fichier de secours.",
    "sync.rescue.error.too_large": "Une partie du fichier est trop grosse pour le serveur.",
    "sync.rescue.error.server": "Le serveur n'a pas pu accepter le fichier."
```
**ar**
```json
    "sync.duration": "{{hours}} س {{minutes}} د",
    "sync.pill.warning": "بدون انترنيت منذ {{hours}} س · {{count}} في الانتظار",
    "sync.pill.last_warning": "يتوقف بعد {{time}}",
    "sync.pill.blocked": "متوقف · المزامنة مطلوبة",
    "sync.banner.warning_title": "بدون انترنيت منذ {{hours}} ساعة",
    "sync.banner.warning_body": "السجلات المحفوظة على هذا الحاسوب فقط: {{count}}. اتصل بالانترنيت لإرسالها. قد تكون الأسعار والمخزون قديمة.",
    "sync.banner.warning_body_none": "لا شيء في الانتظار، لكن الأسعار والمخزون على هذا الحاسوب تقدُم. اتصل بالانترنيت.",
    "sync.banner.last_title": "يتوقف البيع بعد {{time}}",
    "sync.banner.last_body": "هذا الصندوق بدون انترنيت منذ {{hours}} ساعة. سيتم رفض المبيعات الجديدة عند {{limit}} ساعة ما لم يتزامن. السجلات المحفوظة على هذا الحاسوب فقط: {{count}}.",
    "sync.banner.blocked_title": "توقفت المبيعات الجديدة على هذا الصندوق",
    "sync.banner.blocked_body": "بدون انترنيت منذ {{hours}} ساعة (الحد {{limit}} ساعة). ما زال بإمكانك الاطلاع على كل شيء وإعادة طباعة الفواتير. اتصل بالانترنيت واضغط حاول المزامنة. السجلات المحفوظة على هذا الحاسوب فقط: {{count}}.",
    "sync.banner.many_title": "سجلات كثيرة في الانتظار",
    "sync.banner.many_body": "السجلات المحفوظة على هذا الحاسوب فقط: {{count}}. اتصل بالانترنيت قريباً.",
    "sync.banner.try_sync": "حاول المزامنة",
    "sync.banner.trying": "جارٍ المحاولة…",
    "sync.banner.still_offline": "ما زال الاتصال بـ Blink غير متاح.",
    "sync.banner.open_sync": "افتح المزامنة",
    "sync.blocked.error": "هذا الصندوق بدون انترنيت منذ وقت طويل ولا يمكنه تسجيل عمل جديد. اتصل بالانترنيت وزامِن أولاً.",
    "sync.rescue.download": "نزّل ملف الإنقاذ",
    "sync.rescue.download_hint": "يحفظ كل السجلات المنتظرة على هذا الحاسوب في ملف واحد. يمكن للمالك رفعه من أي صندوق متصل.",
    "sync.rescue.downloaded": "تم حفظ ملف الإنقاذ ({{count}} سجلاً).",
    "sync.rescue.nothing": "لا شيء في الانتظار، فلا شيء يُنقَذ.",
    "sync.rescue.failed": "تعذّر إنشاء ملف الإنقاذ.",
    "sync.rescue.upload_title": "ارفع ملف إنقاذ",
    "sync.rescue.upload_hint": "اختر ملفاً محفوظاً من صندوق آخر. ما تملكه Blink مسبقاً يُتجاهل، فالرفع مرتين آمن.",
    "sync.rescue.choose": "اختر ملفاً",
    "sync.rescue.uploading": "جارٍ الرفع {{done}} من {{total}}…",
    "sync.rescue.done": "تم. الجديد: {{applied}}. موجود مسبقاً: {{duplicate}}. للمراجعة: {{review}}. مرفوض: {{rejected}}.",
    "sync.rescue.incomplete": "توقف مبكراً لأن الخادم طلب إعادة المحاولة. ارفع الملف نفسه مجدداً للمتابعة.",
    "sync.rescue.error.not_json": "هذا ليس ملف إنقاذ.",
    "sync.rescue.error.wrong_format": "هذا ليس ملف إنقاذ من Blink.",
    "sync.rescue.error.newer_version": "أُنشئ هذا الملف بنسخة أحدث من Blink POS. حدّث هذا التطبيق أولاً.",
    "sync.rescue.error.wrong_store": "هذا الملف يخص متجراً آخر.",
    "sync.rescue.error.empty": "لا توجد سجلات في هذا الملف.",
    "sync.rescue.error.damaged": "هذا الملف تالف أو ناقص.",
    "sync.rescue.error.unknown_device": "لا تعرف Blink الصندوق الذي أنشأ هذا الملف.",
    "sync.rescue.error.offline": "لا يوجد اتصال. حاول مجدداً عند عودة الانترنيت.",
    "sync.rescue.error.auth": "تم تسجيل خروجك. سجّل الدخول وأعد المحاولة.",
    "sync.rescue.error.denied": "فقط المالك أو المدير يمكنه رفع ملف إنقاذ.",
    "sync.rescue.error.too_large": "جزء من الملف أكبر مما يقبله الخادم.",
    "sync.rescue.error.server": "تعذّر على الخادم قبول الملف."
```

- [ ] **Step 2: `stats.json`** (same way)

en
```json
    "stats.offline.as_of": "Offline. Showing the last figures from {{time}}.",
    "stats.offline.no_cache": "These figures need internet and none were saved on this PC for this period yet.",
    "stats.offline.today_title": "Sold on this PC today",
    "stats.offline.today_hint": "Counted from this PC's own sales. Other tills and online orders are not included until you are back online.",
    "stats.offline.today_revenue": "Revenue",
    "stats.offline.today_sales": "Sales",
    "stats.offline.today_items": "Items sold"
```
fr
```json
    "stats.offline.as_of": "Hors ligne. Derniers chiffres connus du {{time}}.",
    "stats.offline.no_cache": "Ces chiffres demandent internet et aucun n'a encore été gardé sur ce PC pour cette période.",
    "stats.offline.today_title": "Vendu sur ce PC aujourd'hui",
    "stats.offline.today_hint": "Calculé à partir des ventes de ce PC. Les autres caisses et les commandes en ligne ne sont pas comptées avant le retour d'internet.",
    "stats.offline.today_revenue": "Chiffre d'affaires",
    "stats.offline.today_sales": "Ventes",
    "stats.offline.today_items": "Articles vendus"
```
ar
```json
    "stats.offline.as_of": "بدون انترنيت. آخر الأرقام المعروفة بتاريخ {{time}}.",
    "stats.offline.no_cache": "هذه الأرقام تحتاج إلى الانترنيت ولم يُحفظ شيء منها على هذا الحاسوب لهذه الفترة بعد.",
    "stats.offline.today_title": "المباع اليوم على هذا الحاسوب",
    "stats.offline.today_hint": "محسوب من مبيعات هذا الحاسوب نفسه. لا تدخل الصناديق الأخرى والطلبات عبر الانترنيت حتى تعود الشبكة.",
    "stats.offline.today_revenue": "رقم المبيعات",
    "stats.offline.today_sales": "المبيعات",
    "stats.offline.today_items": "المواد المباعة"
```

- [ ] **Step 3: Check the three files have the same keys, then commit**

```bash
cd ~/safwanPos-wt/pos-offline && node -e '
const fs=require("fs");let bad=0;
for(const f of ["sync","stats"]){const k=l=>Object.keys(JSON.parse(fs.readFileSync(`src/locales/${l}/${f}.json`,"utf8"))).sort().join("|");
 for(const l of ["fr","ar"]) if(k("en")!==k(l)){bad++;console.log("MISMATCH",f,l)}}
process.exit(bad)' && echo keys-match
git add -A && git commit -m "feat(offline): texts for limits, rescue file and offline stats (en/fr/ar)

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```
Expected: `keys-match`.

---

## Task 10: Offline view, timers and the closing beacon in the sync context (POS, test first)

**Files:**
- Create: `src/lib/offline/closing-beacon.ts`, `src/lib/offline/__tests__/closing-beacon.test.ts`
- Modify: `src/context/sync-context.tsx`

- [ ] **Step 1: The tests** — `src/lib/offline/__tests__/closing-beacon.test.ts`

```ts
import { describe, expect, it, vi } from "vitest";

import { closingBeacon, sendClosingBeacon } from "@/lib/offline/closing-beacon";

describe("closingBeacon", () => {
  it("is a heartbeat with closing: true and what is still waiting", () => {
    const b = closingBeacon("dev-1", 3, "2026-12-10T08:00:00.000Z", "fr");
    expect(b.url).toBe("/sync-api/beat");
    expect(JSON.parse(b.body)).toEqual({ device_id: "dev-1", pending: 3, oldest_pending_at: "2026-12-10T08:00:00.000Z", closing: true, lang: "fr" });
  });
  it("never sends a negative or fractional count, and leaves the language out when unknown", () => {
    const body = JSON.parse(closingBeacon("d", -2.7, null).body);
    expect(body.pending).toBe(0);
    expect("lang" in body).toBe(false);
  });
});

describe("sendClosingBeacon", () => {
  it("uses navigator.sendBeacon with a JSON blob", () => {
    const sendBeacon = vi.fn(() => true);
    expect(sendClosingBeacon({ sendBeacon }, closingBeacon("d", 0, null))).toBe(true);
    const [url, blob] = sendBeacon.mock.calls[0] as unknown as [string, Blob];
    expect(url).toBe("/sync-api/beat");
    expect(blob.type).toBe("application/json");
  });
  it("falls back to a keep-alive fetch", () => {
    const fetchImpl = vi.fn(async () => new Response("{}"));
    expect(sendClosingBeacon(undefined, closingBeacon("d", 0, null), fetchImpl as unknown as typeof fetch)).toBe(true);
    expect((fetchImpl.mock.calls[0] as unknown[])[1]).toMatchObject({ method: "POST", keepalive: true });
  });
  it("never throws", () => {
    expect(sendClosingBeacon({ sendBeacon: () => { throw new Error("x"); } }, closingBeacon("d", 0, null), undefined)).toBe(false);
  });
});
```

- [ ] **Step 2: Run, fail; then the module** — `src/lib/offline/closing-beacon.ts`

```ts
export interface Beacon {
  url: string;
  body: string;
}

/** The last heartbeat of a session: "closing", with what was still waiting (the server only trusts it when that is 0). */
export function closingBeacon(deviceId: string, pending: number, oldestPendingAt: string | null, lang?: string): Beacon {
  return {
    url: "/sync-api/beat",
    body: JSON.stringify({
      device_id: deviceId,
      pending: Math.max(0, Math.floor(pending)),
      oldest_pending_at: oldestPendingAt,
      closing: true,
      ...(lang ? { lang } : {}),
    }),
  };
}

/** Fire and forget; works while the page is being torn down. Returns whether it was handed to the browser. */
export function sendClosingBeacon(
  nav: { sendBeacon?: (url: string, data?: BodyInit | null) => boolean } | undefined,
  b: Beacon,
  fetchImpl: typeof fetch | undefined = typeof fetch !== "undefined" ? fetch : undefined
): boolean {
  try {
    if (nav?.sendBeacon) return nav.sendBeacon(b.url, new Blob([b.body], { type: "application/json" }));
    if (fetchImpl) {
      void fetchImpl(b.url, { method: "POST", body: b.body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => undefined);
      return true;
    }
  } catch {
    // The page is closing; nothing to do.
  }
  return false;
}
```
Run `npx vitest run src/lib/offline/__tests__/closing-beacon.test.ts` → green.

- [ ] **Step 3: Sync context** — `src/context/sync-context.tsx`. Edits:

(a) imports: replace `import { PosLocalDb } from "@/lib/offline/db";` with
```ts
import { useLanguage } from "@/context/language-context";
import { PosLocalDb, getDeviceId } from "@/lib/offline/db";
import { closingBeacon, sendClosingBeacon } from "@/lib/offline/closing-beacon";
import { ratchetClock, readClockMeta } from "@/lib/offline/offline-guard";
import { OFFLINE_IDLE, offlineView, type OfflineView } from "@/lib/offline/offline-state";
```
change `import { enqueue as enqueueOp, pendingCount, type EnqueueInput } from "@/lib/offline/outbox";` to also import `oldestPendingAt`, and `import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";` to add `useMemo`.

(b) in `SyncContextValue` add `/** Offline age phase for banners, the pill and screens. */ offline: OfflineView;` and in the default context value add `offline: OFFLINE_IDLE,`.

(c) engine creation: replace `const engine = new SyncEngine(local, httpTransport());` with `const engine = new SyncEngine(local, httpTransport(), { lang: () => langRef.current });` and, below `const live = useRef<...>(null);` add
```ts
  const { language } = useLanguage();
  const langRef = useRef<string>(language);
  useEffect(() => {
    langRef.current = language;
  }, [language]);
```

(d) after the `shown` line (`const shown = ...`) and before `return`, add:
```ts
  // Offline age: from local meta (same in every tab), re-evaluated by a timer; every second only while a countdown is on screen.
  const clockMeta = useLiveQuery(async () => (db ? readClockMeta(db) : undefined), [db]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const offline = useMemo<OfflineView>(
    () => (clockMeta ? offlineView({ ...clockMeta, now: new Date(nowMs), pending: shown.pending, online: state.connectivity !== "offline" }) : OFFLINE_IDLE),
    [clockMeta, nowMs, shown.pending, state.connectivity]
  );
  const tickMs = offline.phase === "last_warning" ? 1_000 : 30_000;
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), tickMs);
    return () => clearInterval(id);
  }, [tickMs]);
  // Keep the clock high-water mark moving while the POS is open, so a PC date set back later cannot hide the outage.
  useEffect(() => {
    if (!db) return;
    const id = setInterval(() => void ratchetClock(db, new Date()).catch(() => undefined), 60_000);
    return () => clearInterval(id);
  }, [db]);

  // The window is closing: tell Blink, so a clean close is not mistaken for an outage (spec §9).
  const oldest = useLiveQuery(async () => (db ? oldestPendingAt(db) : null), [db]);
  const latest = useRef({ pending: 0, oldest: null as string | null });
  latest.current = { pending: shown.pending, oldest: oldest ?? null };
  useEffect(() => {
    if (!db) return;
    let deviceId: string | null = null;
    void getDeviceId(db).then((id) => { deviceId = id; }).catch(() => undefined);
    const onHide = () => {
      if (deviceId) sendClosingBeacon(typeof navigator !== "undefined" ? navigator : undefined, closingBeacon(deviceId, latest.current.pending, latest.current.oldest, langRef.current));
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [db]);
```
(e) the provider value: `value={{ state: shown, db, syncNow, enqueue, offline }}`.

- [ ] **Step 4: Verify and commit**

```bash
npx vitest run && npm run typecheck && npm run lint
git add -A && git commit -m "feat(offline): offline view, clock timers and the closing beacon in the sync context

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 11: Banners, blocked screen, status pill, refused-sale text, notification targets (POS)

**Files:**
- Create: `src/components/sync/offline-banner.tsx`, `src/components/sync/use-rescue-download.ts` (filled in Task 12; this task imports it), `src/lib/__tests__/store-notifications.test.ts`
- Modify: `src/components/main-layout.tsx`, `src/components/sync/sync-pill.tsx`, `src/components/pos/pos-page-client.tsx`, `src/lib/store-notifications.ts`

Do Task 12 Steps 1–4 (the rescue file module and the hook) first if working strictly in order of dependencies; this task only mounts the UI.

- [ ] **Step 1: The banner** — `src/components/sync/offline-banner.tsx`

```tsx
"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CloudOff, FileDown, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useRescueDownload } from "@/components/sync/use-rescue-download";
import { Button } from "@/components/ui/button";
import { useSync } from "@/context/sync-context";
import { splitDuration } from "@/lib/offline/offline-state";
import { cn } from "@/lib/utils";

const TONE = {
  amber: "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100",
  red: "border-red-300 bg-red-50 text-red-900 dark:border-red-900 dark:bg-red-950/50 dark:text-red-100",
} as const;

function Bar({ tone, icon: Icon, title, body, children }: { tone: keyof typeof TONE; icon: typeof CloudOff; title: string; body: string; children?: React.ReactNode }) {
  return (
    <div role={tone === "red" ? "alert" : "status"} className={cn("flex flex-wrap items-start gap-3 border-b px-3 py-2.5 text-sm sm:px-6", TONE[tone])}>
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        <p className="text-xs opacity-90 sm:text-sm">{body}</p>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** Persistent banners for the 12 h warning, the 60 h countdown, the 72 h block and 500 waiting records (spec §7). */
export function OfflineBanner() {
  const { t } = useTranslation();
  const { offline, state, syncNow } = useSync();
  const { download, busy: rescuing } = useRescueDownload();
  const [asked, setAsked] = useState(false);
  const [trying, setTrying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const trySync = () => {
    setAsked(true);
    setTrying(true);
    syncNow();
    timer.current = setTimeout(() => setTrying(false), 4_000);
  };
  const count = state.pending;
  const limit = offline.limits.block_h;
  const left = t("sync.duration", { ...splitDuration(offline.blocksInMs ?? 0) });

  if (offline.phase === "blocked") {
    return (
      <Bar tone="red" icon={AlertTriangle} title={t("sync.banner.blocked_title")} body={t("sync.banner.blocked_body", { hours: offline.hours, limit, count })}>
        <Button size="sm" onClick={trySync} disabled={trying}>
          <RefreshCw className={cn("h-4 w-4", trying && "animate-spin")} aria-hidden />
          {trying ? t("sync.banner.trying") : t("sync.banner.try_sync")}
        </Button>
        <Button size="sm" variant="outline" onClick={() => void download()} disabled={rescuing}>
          <FileDown className="h-4 w-4" aria-hidden />
          {t("sync.rescue.download")}
        </Button>
        {asked && !trying && state.connectivity === "offline" && <span className="text-xs font-medium">{t("sync.banner.still_offline")}</span>}
      </Bar>
    );
  }
  if (offline.phase === "last_warning") {
    return (
      <Bar tone="red" icon={AlertTriangle} title={t("sync.banner.last_title", { time: left })} body={t("sync.banner.last_body", { hours: offline.hours, limit, count })}>
        <Button size="sm" variant="outline" onClick={() => void download()} disabled={rescuing}>
          <FileDown className="h-4 w-4" aria-hidden />
          {t("sync.rescue.download")}
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link href="/settings/sync">{t("sync.banner.open_sync")}</Link>
        </Button>
      </Bar>
    );
  }
  if (offline.phase === "warning") {
    return (
      <Bar tone="amber" icon={CloudOff} title={t("sync.banner.warning_title", { hours: offline.hours })} body={count > 0 ? t("sync.banner.warning_body", { count }) : t("sync.banner.warning_body_none")}>
        <Button size="sm" variant="outline" asChild>
          <Link href="/settings/sync">{t("sync.banner.open_sync")}</Link>
        </Button>
      </Bar>
    );
  }
  if (offline.manyWaiting) {
    return <Bar tone="amber" icon={CloudOff} title={t("sync.banner.many_title")} body={t("sync.banner.many_body", { count })} />;
  }
  return null;
}
```

- [ ] **Step 2: Mount it** — `src/components/main-layout.tsx`: add `import { OfflineBanner } from "@/components/sync/offline-banner";` and after `</header>` (before `{children}`) add `{user && <OfflineBanner />}`.

- [ ] **Step 3: The pill** — `src/components/sync/sync-pill.tsx`. Change `function look(s: SyncState, t: ...)` to `function look(s: SyncState, o: OfflineView, t: ...)`, add `import type { OfflineView } from "@/lib/offline/offline-state";` and `import { splitDuration } from "@/lib/offline/offline-state";`, and insert as the **first two** lines of its body (before the `s.problem` check):

```ts
  if (o.phase === "blocked") return { icon: AlertTriangle, label: t("sync.pill.blocked"), tone: "text-red-700 border-red-300 bg-red-50 dark:bg-red-950/40" };
  if (o.phase === "last_warning") {
    return { icon: AlertTriangle, label: t("sync.pill.last_warning", { time: t("sync.duration", { ...splitDuration(o.blocksInMs ?? 0) }) }), tone: "text-red-700 border-red-300 bg-red-50 dark:bg-red-950/40" };
  }
  if (o.phase === "warning") return { icon: CloudOff, label: t("sync.pill.warning", { hours: o.hours, count: s.pending }), tone: "text-amber-800 border-amber-300 bg-amber-100 dark:bg-amber-950/60" };
```
In `SyncPill` change `const { state } = useSync();` to `const { state, offline } = useSync();` and `look(state, t as never)` to `look(state, offline, t as never)`.

- [ ] **Step 4: A refused sale says why** — `src/components/pos/pos-page-client.tsx`, in the `catch (error)` of the sale, replace
```ts
      const code = error instanceof Error ? error.message : '';
      const known: Record<string, string> = {
        till_not_registered: t('pos.tillNotReady'),
```
with
```ts
      const code = error instanceof Error ? error.message : '';
      const known: Record<string, string> = {
        offline_blocked: t('sync.blocked.error'),
        till_not_registered: t('pos.tillNotReady'),
```
Do the same in any other screen that catches the result of `enqueue` / `recordSale` (search: `grep -rn "recordSale\|enqueue(" src --include=*.tsx`).

- [ ] **Step 5: Where the owner's notifications open** — `src/lib/store-notifications.ts`, in `notificationTarget`, after the `low_stock` branch add:
```ts
    if (kind === "pos_offline") return { href: "/settings/sync" };
    if (kind === "pos_sync_review") return { href: "/settings/sync/review" };
```
(If Stage 1B is not merged, use `/settings/sync` for both.) Test — `src/lib/__tests__/store-notifications.test.ts`:
```ts
import { describe, expect, it } from "vitest";

import { notificationTarget } from "@/lib/store-notifications";

describe("notificationTarget", () => {
  it("opens the sync centre for offline alerts and the review list for flagged records", () => {
    expect(notificationTarget({ type: "alert", payload: { kind: "pos_offline", event: "warned" } })).toEqual({ href: "/settings/sync" });
    expect(notificationTarget({ type: "alert", payload: { kind: "pos_sync_review" } })).toEqual({ href: "/settings/sync/review" });
  });
  it("still opens inventory for low stock", () => {
    expect(notificationTarget({ type: "alert", payload: { kind: "low_stock" } })).toEqual({ href: "/inventory" });
  });
});
```

- [ ] **Step 6: Verify and commit**

```bash
npx vitest run && npm run typecheck && npm run lint
git add -A && git commit -m "feat(offline): offline banners, blocked state, pill phases, refused-sale text, alert targets

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 12: Rescue file — download, upload (POS, test first)

**Files:**
- Create: `src/lib/offline/rescue-file.ts`, `src/lib/offline/rescue-transport.ts`, `src/lib/offline/__tests__/rescue-file.test.ts`, `src/components/sync/use-rescue-download.ts`, `src/components/sync/rescue-upload.tsx`, `src/app/sync-api/rescue/route.ts`
- Modify: `src/components/sync/sync-centre.tsx`

- [ ] **Step 1: The tests** — `src/lib/offline/__tests__/rescue-file.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, setMeta } from "@/lib/offline/db";
import { enqueue } from "@/lib/offline/outbox";
import { RESCUE_FORMAT, buildRescueFile, chunkOps, parseRescueFile, uploadRescue, type RescueSlice } from "@/lib/offline/rescue-file";
import type { WireOp } from "@/lib/offline/types";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`rescue-${++n}`);
});

describe("buildRescueFile", () => {
  it("holds only the waiting operations, in order, with the device and the measured clock skew", async () => {
    await setMeta(db, "device", { id: "x", code: 2, name: "Counter 2", retired: false });
    await setMeta(db, "clockSkewMs", 125_000.4);
    await enqueue(db, { kind: "sync.ping", payload: { n: 1 }, staffId: "staff-1" });
    const b = await enqueue(db, { kind: "sync.ping", payload: { n: 2 } });
    await db.outbox.update(b.opId, { status: "applied" });
    await enqueue(db, { kind: "sync.ping", payload: { n: 3 } });
    const file = await buildRescueFile(db, new Date("2026-12-10T10:00:00.000Z"));
    expect(file).toMatchObject({ format: RESCUE_FORMAT, version: 1, store_id: db.storeId, device_code: 2, device_name: "Counter 2", clock_skew_ms: 125_000, ops_count: 2 });
    expect(file.ops.map((o) => [o.seq, o.staff_id])).toEqual([[1, "staff-1"], [3, null]]);
    expect(file.device_id).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("parseRescueFile", () => {
  const good = async () => JSON.stringify(await (async () => { await enqueue(db, { kind: "sync.ping", payload: 1 }); return buildRescueFile(db); })());
  it("accepts a file made for this store", async () => {
    const r = parseRescueFile(await good(), db.storeId);
    expect(r.ok).toBe(true);
  });
  it("names the reason it refuses a file", async () => {
    const text = await good();
    expect(parseRescueFile("{nope", db.storeId)).toEqual({ ok: false, reason: "not_json" });
    expect(parseRescueFile(JSON.stringify({ format: "other" }), db.storeId)).toEqual({ ok: false, reason: "wrong_format" });
    expect(parseRescueFile(text.replace('"version":1', '"version":2'), db.storeId)).toEqual({ ok: false, reason: "newer_version" });
    expect(parseRescueFile(text, "another-store")).toEqual({ ok: false, reason: "wrong_store" });
    const obj = JSON.parse(text);
    expect(parseRescueFile(JSON.stringify({ ...obj, ops: [], ops_count: 0 }), db.storeId)).toEqual({ ok: false, reason: "empty" });
    expect(parseRescueFile(JSON.stringify({ ...obj, ops_count: 9 }), db.storeId)).toEqual({ ok: false, reason: "damaged" });
    expect(parseRescueFile(JSON.stringify({ ...obj, ops: [{ seq: 1 }] }), db.storeId)).toEqual({ ok: false, reason: "damaged" });
  });
});

const op = (seq: number, pad = 0): WireOp => ({ op_id: `op-${seq}`, seq, kind: "sync.ping", occurred_at: "2026-12-10T10:00:00.000Z", payload: "x".repeat(pad), staff_id: null });

describe("chunkOps", () => {
  it("cuts by count and by size, keeping the order", () => {
    const ops = Array.from({ length: 7 }, (_, i) => op(i + 1));
    expect(chunkOps(ops, 3).map((c) => c.map((o) => o.seq))).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
    expect(chunkOps([op(1, 600), op(2, 600), op(3, 600)], 100, 1000).map((c) => c.length)).toEqual([1, 1, 1]);
    expect(chunkOps([op(3), op(1), op(2)]).flat().map((o) => o.seq)).toEqual([1, 2, 3]);
  });
});

describe("uploadRescue", () => {
  const file = (count: number) => ({ format: RESCUE_FORMAT, version: 1 as const, created_at: "", store_id: "s", device_id: "d", device_code: 1, device_name: "T", clock_skew_ms: null, app_version: null, ops_count: count, ops: Array.from({ length: count }, (_, i) => op(i + 1)) });
  const slice = (ops: WireOp[], over: Partial<Record<string, "applied" | "review" | "rejected" | "retry">> = {}, dup: string[] = []): RescueSlice => ({
    results: ops.map((o) => ({ op_id: o.op_id, status: over[o.op_id] ?? "applied", duplicate: dup.includes(o.op_id) })),
  });

  it("sends the slices in order and adds up the answers (known operations count as duplicates)", async () => {
    const seen: number[][] = [];
    const totals = await uploadRescue(file(5), async (ops) => (seen.push(ops.map((o) => o.seq)), slice(ops, { "op-4": "review" }, ["op-1"])), undefined, 2);
    expect(seen).toEqual([[1, 2], [3, 4], [5]]);
    expect(totals).toEqual({ applied: 3, duplicate: 1, review: 1, rejected: 0, retry: 0, complete: true });
  });

  it("stops at the first slice the server asks to retry, so order is never broken", async () => {
    const seen: number[][] = [];
    const totals = await uploadRescue(file(6), async (ops) => (seen.push(ops.map((o) => o.seq)), slice(ops, { "op-3": "retry" })), undefined, 2);
    expect(seen).toEqual([[1, 2], [3, 4]]);
    expect(totals.complete).toBe(false);
    expect(totals.retry).toBe(1);
  });

  it("uploading the same file twice leaves the second run with nothing new", async () => {
    const done = new Set<string>();
    const send = async (ops: WireOp[]) => ({ results: ops.map((o) => { const dup = done.has(o.op_id); done.add(o.op_id); return { op_id: o.op_id, status: "applied" as const, duplicate: dup }; }) });
    const first = await uploadRescue(file(4), send, undefined, 2);
    const second = await uploadRescue(file(4), send, undefined, 2);
    expect([first.applied, second.applied, second.duplicate]).toEqual([4, 0, 4]);
  });

  it("reports progress", async () => {
    const seen: [number, number][] = [];
    await uploadRescue(file(3), async (ops) => slice(ops), (d, t) => seen.push([d, t]), 2);
    expect(seen.at(-1)).toEqual([3, 3]);
  });
});
```

- [ ] **Step 2: Run, fail; then** `src/lib/offline/rescue-file.ts`

```ts
import { getDeviceId, getMeta, type PosLocalDb } from "@/lib/offline/db";
import { pendingOps } from "@/lib/offline/outbox";
import type { SyncDevice, WireOp } from "@/lib/offline/types";

export const RESCUE_FORMAT = "blink-pos-rescue";
export const RESCUE_VERSION = 1;
/** Larger files are refused before reading them into memory twice. */
export const RESCUE_MAX_FILE_BYTES = 50_000_000;
/** One request carries at most this much (server limit: 500 operations / 4 MB). */
export const RESCUE_CHUNK_OPS = 200;
export const RESCUE_CHUNK_BYTES = 2_000_000;

export interface RescueFile {
  format: typeof RESCUE_FORMAT;
  version: 1;
  created_at: string;
  store_id: string;
  device_id: string;
  device_code: number | null;
  device_name: string | null;
  /** Blink's clock minus this PC's, measured at its last heartbeat. */
  clock_skew_ms: number | null;
  app_version: string | null;
  ops_count: number;
  ops: WireOp[];
}

/** Every operation still waiting on this till, in the order it was made. */
export async function buildRescueFile(db: PosLocalDb, now: Date = new Date()): Promise<RescueFile> {
  const ops = await pendingOps(db, Number.MAX_SAFE_INTEGER);
  const device = await getMeta<SyncDevice>(db, "device");
  const skew = await getMeta<number>(db, "clockSkewMs");
  return {
    format: RESCUE_FORMAT,
    version: RESCUE_VERSION,
    created_at: now.toISOString(),
    store_id: db.storeId,
    device_id: await getDeviceId(db),
    device_code: device?.code ?? null,
    device_name: device?.name ?? null,
    clock_skew_ms: typeof skew === "number" && Number.isFinite(skew) ? Math.round(skew) : null,
    app_version: null,
    ops_count: ops.length,
    ops: ops.map((o) => ({ op_id: o.opId, seq: o.seq, kind: o.kind, occurred_at: o.occurredAt, payload: o.payload, staff_id: o.staffId ?? null })),
  };
}

export function rescueFileName(f: Pick<RescueFile, "created_at" | "device_code">): string {
  const stamp = f.created_at.slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  return `blink-rescue-till${f.device_code ?? "x"}-${stamp}.json`;
}

export type RescueRefusal = "not_json" | "wrong_format" | "newer_version" | "wrong_store" | "empty" | "damaged";
export type RescueParse = { ok: true; file: RescueFile } | { ok: false; reason: RescueRefusal };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const fail = (reason: RescueRefusal): RescueParse => ({ ok: false, reason });

export function parseRescueFile(text: string, storeId: string): RescueParse {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return fail("not_json");
  }
  if (!isObj(raw) || raw.format !== RESCUE_FORMAT || typeof raw.version !== "number" || raw.version < 1) return fail("wrong_format");
  if (raw.version > RESCUE_VERSION) return fail("newer_version");
  if (raw.store_id !== storeId) return fail("wrong_store");
  if (typeof raw.device_id !== "string" || !Array.isArray(raw.ops)) return fail("damaged");
  if (raw.ops.length === 0) return fail("empty");
  if (raw.ops_count !== raw.ops.length) return fail("damaged");
  const ok = raw.ops.every((o) => isObj(o) && typeof o.op_id === "string" && typeof o.seq === "number" && typeof o.kind === "string" && typeof o.occurred_at === "string");
  return ok ? { ok: true, file: raw as unknown as RescueFile } : fail("damaged");
}

export function chunkOps(ops: WireOp[], maxOps = RESCUE_CHUNK_OPS, maxBytes = RESCUE_CHUNK_BYTES): WireOp[][] {
  const chunks: WireOp[][] = [];
  let cur: WireOp[] = [];
  let bytes = 0;
  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    const size = JSON.stringify(op).length;
    if (cur.length && (cur.length >= maxOps || bytes + size > maxBytes)) {
      chunks.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(op);
    bytes += size;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

export interface RescueSlice {
  results: { op_id: string; status: "applied" | "review" | "rejected" | "retry"; duplicate: boolean }[];
}
export interface RescueTotals {
  applied: number;
  duplicate: number;
  review: number;
  rejected: number;
  retry: number;
  /** Every slice was settled (nothing left to retry). */
  complete: boolean;
}

/** Sends the file slice by slice, in order; stops at the first slice with a `retry` (later records depend on earlier ones). */
export async function uploadRescue(
  file: Pick<RescueFile, "ops">,
  send: (ops: WireOp[]) => Promise<RescueSlice>,
  onProgress?: (done: number, total: number) => void,
  maxOps = RESCUE_CHUNK_OPS
): Promise<RescueTotals> {
  const totals: RescueTotals = { applied: 0, duplicate: 0, review: 0, rejected: 0, retry: 0, complete: true };
  const total = file.ops.length;
  let done = 0;
  for (const slice of chunkOps(file.ops, maxOps)) {
    const res = await send(slice);
    for (const r of res.results) {
      if (r.status === "retry") totals.retry++;
      else if (r.duplicate) totals.duplicate++;
      else if (r.status === "applied") totals.applied++;
      else if (r.status === "review") totals.review++;
      else totals.rejected++;
    }
    done += slice.length;
    onProgress?.(done, total);
    if (totals.retry > 0) {
      totals.complete = false;
      break;
    }
  }
  return totals;
}

/** Browser only: build the file and hand it to the user. Returns how many records it holds. */
export async function saveRescueFile(db: PosLocalDb): Promise<number> {
  const file = await buildRescueFile(db);
  if (file.ops_count === 0) return 0;
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = rescueFileName(file);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return file.ops_count;
}
```
Run `npx vitest run src/lib/offline/__tests__/rescue-file.test.ts` → green.

- [ ] **Step 3: Transport and bridge** — `src/lib/offline/rescue-transport.ts`

```ts
import { RESCUE_FORMAT, RESCUE_VERSION, type RescueSlice } from "@/lib/offline/rescue-file";
import type { WireOp } from "@/lib/offline/types";

export type RescueErrorReason = "offline" | "auth" | "denied" | "wrong_store" | "unknown_device" | "too_large" | "server";
export class RescueError extends Error {
  constructor(readonly reason: RescueErrorReason, message: string) {
    super(message);
    this.name = "RescueError";
  }
}

export interface RescueRequest {
  file_id: string;
  store_id: string;
  device_id: string;
  uploader_device_id: string | null;
  clock_skew_ms: number | null;
  ops: WireOp[];
}

/** One slice of a rescue file, through the same-origin bridge (it adds the httpOnly POS token). */
export async function postRescue(req: RescueRequest, fetchImpl: typeof fetch = fetch): Promise<RescueSlice> {
  let res: Response;
  try {
    res = await fetchImpl("/sync-api/rescue", {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(90_000),
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ format: RESCUE_FORMAT, version: RESCUE_VERSION, ...req, uploader_device_id: req.uploader_device_id ?? undefined }),
    });
  } catch (e) {
    throw new RescueError("offline", e instanceof Error ? e.message : "Network error");
  }
  if (!(res.headers.get("content-type") ?? "").includes("application/json")) throw new RescueError("offline", "Not a Blink answer");
  const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string; results?: RescueSlice["results"] };
  if (res.ok && Array.isArray(body.results)) return { results: body.results };
  if (res.status === 401) throw new RescueError("auth", body.error ?? "401");
  if (res.status === 403) throw new RescueError("denied", body.error ?? "403");
  if (res.status === 413 || body.code === "too_large") throw new RescueError("too_large", body.error ?? "413");
  if (body.code === "wrong_store" || body.code === "unknown_device") throw new RescueError(body.code, body.error ?? body.code);
  if (res.status === 502 || res.status === 503 || res.status === 504 || body.code === "network") throw new RescueError("offline", body.error ?? "offline");
  throw new RescueError("server", body.error ?? `HTTP ${res.status}`);
}
```
`src/app/sync-api/rescue/route.ts`

```ts
import { forwardSync } from "@/lib/blink/sync-proxy";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return forwardSync("/pos/sync/rescue", { method: "POST", body: await req.text() }, req.headers.get("user-agent"));
}
```

- [ ] **Step 4: Download hook** — `src/components/sync/use-rescue-download.ts`

```ts
"use client";

import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { useSync } from "@/context/sync-context";
import { useToast } from "@/hooks/use-toast";
import { saveRescueFile } from "@/lib/offline/rescue-file";

/** "Download rescue file": the waiting records of this PC as one JSON file. Open to every role (it is this PC's own data). */
export function useRescueDownload() {
  const { t } = useTranslation();
  const { db } = useSync();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const download = useCallback(async () => {
    if (!db) return;
    setBusy(true);
    try {
      const count = await saveRescueFile(db);
      toast({ title: count > 0 ? t("sync.rescue.downloaded", { count }) : t("sync.rescue.nothing") });
    } catch {
      toast({ variant: "destructive", title: t("sync.rescue.failed") });
    } finally {
      setBusy(false);
    }
  }, [db, t, toast]);

  return { download, busy };
}
```

- [ ] **Step 5: Upload card (owner / manager)** — `src/components/sync/rescue-upload.tsx`

```tsx
"use client";

import { useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { getDeviceId } from "@/lib/offline/db";
import { RESCUE_MAX_FILE_BYTES, parseRescueFile, uploadRescue, type RescueTotals } from "@/lib/offline/rescue-file";
import { RescueError, postRescue } from "@/lib/offline/rescue-transport";

/** Upload a rescue file made by another till. Owner / manager only; safe to repeat (every record has its own id). */
export function RescueUpload() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { db } = useSync();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [totals, setTotals] = useState<RescueTotals | null>(null);

  const canUpload = user?.posRole === "owner" || user?.posRole === "manager";
  if (!canUpload || !user?.storeId) return null;

  const run = async (f: File) => {
    setError(null);
    setTotals(null);
    if (!db) return;
    if (f.size > RESCUE_MAX_FILE_BYTES) return setError(t("sync.rescue.error.damaged"));
    const parsed = parseRescueFile(await f.text(), user.storeId!);
    if (!parsed.ok) return setError(t(`sync.rescue.error.${parsed.reason}` as never));
    const { file } = parsed;
    const fileId = crypto.randomUUID();
    const uploader = await getDeviceId(db);
    try {
      setProgress([0, file.ops.length]);
      const result = await uploadRescue(
        file,
        (ops) => postRescue({ file_id: fileId, store_id: file.store_id, device_id: file.device_id, uploader_device_id: uploader, clock_skew_ms: file.clock_skew_ms, ops }),
        (done, total) => setProgress([done, total])
      );
      setTotals(result);
    } catch (e) {
      setError(t(`sync.rescue.error.${e instanceof RescueError ? e.reason : "server"}` as never));
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("sync.rescue.upload_title")}</CardTitle>
        <CardDescription>{t("sync.rescue.upload_hint")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <input ref={input} type="file" accept="application/json,.json" className="hidden" onChange={(e) => e.target.files?.[0] && void run(e.target.files[0])} />
        <div>
          <Button variant="outline" onClick={() => input.current?.click()} disabled={progress !== null}>
            <FileUp className="h-4 w-4" aria-hidden />
            {progress ? t("sync.rescue.uploading", { done: progress[0], total: progress[1] }) : t("sync.rescue.choose")}
          </Button>
        </div>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        {totals && <p className="text-sm">{t("sync.rescue.done", totals)}{!totals.complete && <span className="block text-amber-700">{t("sync.rescue.incomplete")}</span>}</p>}
      </CardContent>
    </Card>
  );
}
```

- [ ] **Step 6: Sync centre** — `src/components/sync/sync-centre.tsx`: add imports `import { FileDown } from "lucide-react";` (merge into the existing lucide import), `import { RescueUpload } from "@/components/sync/rescue-upload";`, `import { useRescueDownload } from "@/components/sync/use-rescue-download";`. Inside the component after `const busy = ...` add `const { download, busy: rescuing } = useRescueDownload();`. In the button row, after the `{install && (...)}` block, add:

```tsx
            <Button variant="outline" onClick={() => void download()} disabled={rescuing || state.pending === 0} title={t("sync.rescue.download_hint")}>
              <FileDown className="h-4 w-4" aria-hidden />
              {t("sync.rescue.download")}
            </Button>
```
and just before the `{canManage && tills.length > 0 && (` card add `<RescueUpload />`.

- [ ] **Step 7: Verify and commit**

```bash
npx vitest run && npm run typecheck && npm run lint
git add -A && git commit -m "feat(offline): rescue file — download from any till, upload (owner/manager) through the bridge

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 13: Stats offline — last figures "as of" plus today from the local sales (POS, test first)

**Files:**
- Create: `src/lib/offline/local-stats.ts`, `src/lib/offline/stats-cache.ts`, `src/lib/offline/__tests__/local-stats.test.ts`, `src/components/stats/local-today-card.tsx`
- Modify: `src/components/stats/stats-page-client.tsx`, `src/app/sw.ts`

- [ ] **Step 1: The tests** — `src/lib/offline/__tests__/local-stats.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { todayTotals } from "@/lib/offline/local-stats";
import { loadStats, saveStats } from "@/lib/offline/stats-cache";

const sale = (iso: string, total: number, discount: number, qty: number[]) => ({ saleDate: new Date(iso), totalAmount: total, discount, items: qty.map((quantity) => ({ quantity })) });

describe("todayTotals", () => {
  const now = new Date(2026, 11, 10, 15, 0, 0); // local time
  it("counts today's sales only, revenue net of the discount, items as quantities", () => {
    const t = todayTotals(
      [
        sale(new Date(2026, 11, 10, 9, 0).toISOString(), 500, 50, [2, 1]),
        sale(new Date(2026, 11, 10, 14, 59).toISOString(), 120, 0, [1]),
        sale(new Date(2026, 11, 9, 23, 59).toISOString(), 999, 0, [9]),
        sale(new Date(2026, 11, 11, 0, 0).toISOString(), 999, 0, [9]),
      ],
      now
    );
    expect(t).toEqual({ revenue: 570, sales: 2, items: 4 });
  });
  it("is zero with no sales", () => {
    expect(todayTotals([], now)).toEqual({ revenue: 0, sales: 0, items: 0 });
  });
  it("rounds away floating point noise", () => {
    expect(todayTotals([sale(now.toISOString(), 0.1, 0, [1]), sale(now.toISOString(), 0.2, 0, [1])], now).revenue).toBe(0.3);
  });
});

describe("stats cache", () => {
  let db: PosLocalDb;
  beforeEach(() => {
    db = new PosLocalDb(`stats-${Math.random()}`);
  });
  it("keeps the last figures per range with the time they were loaded", async () => {
    await saveStats(db, "7d", { totalRevenue: 10 }, new Date("2026-12-10T09:00:00.000Z"));
    await saveStats(db, "today", { totalRevenue: 1 }, new Date("2026-12-10T09:05:00.000Z"));
    expect(await loadStats<{ totalRevenue: number }>(db, "7d")).toEqual({ at: "2026-12-10T09:00:00.000Z", data: { totalRevenue: 10 } });
    expect(await loadStats(db, "30d")).toBeNull();
  });
});
```

- [ ] **Step 2: Run, fail; then the modules**

`src/lib/offline/local-stats.ts`
```ts
import { roundMoney } from "@/lib/money";

export interface TodayTotals {
  revenue: number;
  sales: number;
  items: number;
}

/** Revenue (net of the sale discount), sales and items of the LOCAL calendar day, from this PC's own sales. */
export function todayTotals(sales: { saleDate: Date; totalAmount: number; discount: number; items: { quantity: number }[] }[], now: Date): TodayTotals {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const end = start + 24 * 3_600_000;
  let revenue = 0;
  let count = 0;
  let items = 0;
  for (const s of sales) {
    const at = new Date(s.saleDate).getTime();
    if (at < start || at >= end) continue;
    revenue += s.totalAmount - s.discount;
    count++;
    for (const i of s.items) items += i.quantity;
  }
  return { revenue: roundMoney(revenue), sales: count, items: Math.round(items * 1000) / 1000 };
}
```
`src/lib/offline/stats-cache.ts`
```ts
import { getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";

/** The last figures the stats screen loaded online, per range ("today", "7d"…), kept in local meta. */
export async function saveStats(db: PosLocalDb, range: string, data: unknown, now: Date = new Date()): Promise<void> {
  await setMeta(db, `stats:${range}`, { at: now.toISOString(), data });
}

export async function loadStats<T>(db: PosLocalDb, range: string): Promise<{ at: string; data: T } | null> {
  return (await getMeta<{ at: string; data: T }>(db, `stats:${range}`)) ?? null;
}
```
Confirm `roundMoney` exists in `@/lib/money` (it is imported by `record-sale.ts`). Run the test → green.

- [ ] **Step 3: Today card** — `src/components/stats/local-today-card.tsx`

```tsx
"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSync } from "@/context/sync-context";
import { useCurrency } from "@/hooks/use-currency";
import { todayTotals } from "@/lib/offline/local-stats";

/** "Sold on this PC today", from the local sales table. Works with no internet; no profit (the till holds no costs). */
export function LocalTodayCard() {
  const { t } = useTranslation();
  const { db } = useSync();
  const { formatCurrency } = useCurrency();
  const totals = useLiveQuery(async () => (db ? todayTotals(await db.sales.toArray(), new Date()) : null), [db]);
  if (!totals) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("stats.offline.today_title")}</CardTitle>
        <CardDescription>{t("stats.offline.today_hint")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-3">
        <div><p className="text-xs text-muted-foreground">{t("stats.offline.today_revenue")}</p><p className="text-xl font-bold">{formatCurrency(totals.revenue)}</p></div>
        <div><p className="text-xs text-muted-foreground">{t("stats.offline.today_sales")}</p><p className="text-xl font-bold tabular-nums">{totals.sales}</p></div>
        <div><p className="text-xs text-muted-foreground">{t("stats.offline.today_items")}</p><p className="text-xl font-bold tabular-nums">{totals.items}</p></div>
      </CardContent>
    </Card>
  );
}
```

- [ ] **Step 4: The stats screen** — `src/components/stats/stats-page-client.tsx`.

(a) imports: add
```ts
import { LocalTodayCard } from "@/components/stats/local-today-card";
import { useSync } from "@/context/sync-context";
import { loadStats, saveStats } from "@/lib/offline/stats-cache";
```
(b) inside `StatsPageClient`, after `const [selectedRange, ...]` add
```ts
  const { db, state: syncState } = useSync();
  const [staleAt, setStaleAt] = useState<string | null>(null);
  // The cached figures hold profit, so they follow the same roles as the page itself (the cached shell skips the middleware).
  const canSeeStats = user?.posRole === "owner" || user?.posRole === "manager" || user?.posRole === "repair";
```
(c) replace the effect body
```ts
        const fetchStats = async (rangeKey: RangeKey) => {
            setIsLoading(true);
            // Resolved here, not at module scope, so "Today" follows the clock.
            const data = await getStatsData(dateRangeFor(rangeKey));
            setStats(data);
            setIsLoading(false);
        };
        fetchStats(selectedRange);
```
with
```ts
        const fetchStats = async (rangeKey: RangeKey) => {
            setIsLoading(true);
            // Resolved here, not at module scope, so "Today" follows the clock.
            let data: StatsData | null = null;
            try {
                data = await getStatsData(dateRangeFor(rangeKey));
            } catch {
                data = null; // offline: the server action could not even be called
            }
            if (data && !data.error) {
                setStats(data);
                setStaleAt(null);
                if (db) void saveStats(db, rangeKey, data);
            } else {
                const cached = db && canSeeStats ? await loadStats<StatsData>(db, rangeKey) : null;
                if (cached) {
                    setStats(cached.data);
                    setStaleAt(cached.at);
                } else {
                    setStaleAt(null);
                    setStats({ ...(data ?? {}), totalRevenue: 0, totalSales: 0, totalItemsSold: 0, totalProfit: 0, salesChartData: [], topProducts: [], totalSuppliers: 0, totalPurchaseOrders: 0, totalPOCost: 0, topSuppliers: [], error: data?.error ?? t('stats.offline.no_cache') });
                }
            }
            setIsLoading(false);
        };
        fetchStats(selectedRange);
```
and change the effect's dependency array `[selectedRange, user]` to `[selectedRange, user, db, canSeeStats]` (add `t` if lint asks).
(d) the early `if (stats.error) { return <div className="p-4">{stats.error}</div>; }` becomes
```tsx
  if (stats.error) {
    return (
      <div className="space-y-4 p-4 md:p-6">
        <p>{stats.error}</p>
        {syncState.connectivity === "offline" && <LocalTodayCard />}
      </div>
    );
  }
```
(e) at the top of the returned page, just inside the outer `<div className="p-4 md:p-6 space-y-6">` of the main return (before the header row) add
```tsx
      {(staleAt || syncState.connectivity === "offline") && (
        <div className="space-y-4">
          {staleAt && <p role="status" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100">{t('stats.offline.as_of', { time: new Date(staleAt).toLocaleString(toLocaleTag(i18n.language), { dateStyle: 'short', timeStyle: 'short' }) })}</p>}
          <LocalTodayCard />
        </div>
      )}
```

- [ ] **Step 5: Cache the shell** — `src/app/sw.ts`: in the `THIN_PAGES` set added by Stage 1A change `new Set(["/pos"])` to `new Set(["/pos", "/stats"])`. (`/stats/page.tsx` is a client page with no shop data in its HTML; the signed-in user in the shell is dropped on sign-out by the `page-shells` cache deletion 1A added.)

- [ ] **Step 6: Verify and commit**

```bash
npx vitest run && npm run typecheck && npm run lint && npm run build
git add -A && git commit -m "feat(offline): stats show last figures 'as of' and today's totals from local sales

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 14: Hardening on the till — killed push, deployment mid-outage, clock set back (POS)

**Files:** Create `src/lib/offline/__tests__/hardening.test.ts`

- [ ] **Step 1: The tests**

```ts
import "fake-indexeddb/auto";

import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, getMeta, setMeta } from "@/lib/offline/db";
import { SyncEngine } from "@/lib/offline/engine";
import { OfflineBlockedError } from "@/lib/offline/offline-guard";
import { offlineView } from "@/lib/offline/offline-state";
import { enqueue, pendingCount, pendingOps } from "@/lib/offline/outbox";
import { TransportError, type SyncTransport } from "@/lib/offline/transport";
import type { PullResponse, WireResult } from "@/lib/offline/types";

let n = 0;
const name = () => `hard-${++n}`;
const beat = { server_now: "2026-12-10T10:00:00.000Z", limits: { warn_h: 12, block_h: 72 }, device: { id: "d", code: 1, name: "Till 1", retired: false } };
const empty: PullResponse = { server_now: beat.server_now, cursor: "c", tables: {} };

/** A server that remembers op ids (like pos_sync_ops) and can lose the reply of a push. */
function server(loseReplies = 0) {
  const stored = new Map<string, string>();
  let lost = loseReplies;
  let received = 0;
  const t: SyncTransport = {
    beat: async () => beat,
    pull: async () => empty,
    push: async (body) => {
      const results: WireResult[] = body.ops.map((o) => {
        received++;
        const dup = stored.has(o.op_id);
        stored.set(o.op_id, "applied");
        return { op_id: o.op_id, status: "applied", duplicate: dup };
      });
      if (lost > 0) {
        lost--;
        throw new TransportError("offline", 0, "reply lost (tab killed)");
      }
      return { server_now: beat.server_now, results };
    },
  };
  return { t, stored, received: () => received };
}

describe("kill the tab mid-push", () => {
  let db: PosLocalDb;
  beforeEach(() => {
    db = new PosLocalDb(name());
  });

  it("records the server received but the till never heard about are sent again and counted once", async () => {
    for (let i = 1; i <= 3; i++) await enqueue(db, { kind: "sync.ping", payload: i });
    const s = server(1);
    const first = await new SyncEngine(db, s.t).syncOnce();
    expect(first.connectivity).toBe("offline");
    expect(await pendingCount(db)).toBe(3);
    expect(s.stored.size).toBe(3);

    const second = await new SyncEngine(db, s.t).syncOnce(); // a fresh engine = the reopened tab
    expect(second.pending).toBe(0);
    expect(s.stored.size).toBe(3);
    expect(s.received()).toBe(6);
    expect((await db.outbox.toArray()).every((o) => o.status === "applied")).toBe(true);
  });

  it("keeps the order after the reopen: nothing queued meanwhile jumps ahead", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    await new SyncEngine(db, server(1).t).syncOnce();
    await enqueue(db, { kind: "sync.ping", payload: 2 });
    expect((await pendingOps(db)).map((o) => o.seq)).toEqual([1, 2]);
  });
});

describe("a new deployment in the middle of an outage", () => {
  it("opens the queue written by the previous schema version, untouched, and keeps counting the outage", async () => {
    const dbName = `blink-pos:${name()}`;
    const storeId = dbName.slice("blink-pos:".length);
    const old = new Dexie(dbName);
    old.version(1).stores({ outbox: "opId, seq, status, [status+seq]", meta: "key", staff: "id", settings: "id" });
    const T0 = Date.parse("2026-12-10T08:00:00.000Z");
    await old.table("meta").bulkPut([
      { key: "seq", value: 3 },
      { key: "lastSyncAt", value: new Date(T0).toISOString() },
      { key: "limits", value: { warn_h: 12, block_h: 72 } },
    ]);
    await old.table("outbox").bulkPut([1, 2, 3].map((seq) => ({ opId: `op-${seq}`, seq, kind: "sync.ping", payload: seq, occurredAt: new Date(T0 + seq * 60_000).toISOString(), status: "pending", attempts: 0, error: null, code: null, result: null, syncedAt: null })));
    old.close();

    const db = new PosLocalDb(storeId); // the new build, newer schema
    expect(await pendingCount(db)).toBe(3);
    expect((await pendingOps(db)).map((o) => o.opId)).toEqual(["op-1", "op-2", "op-3"]);
    const view = offlineView({ lastSyncAt: (await getMeta<string>(db, "lastSyncAt")) ?? null, clockSeenAt: null, now: new Date(T0 + 30 * 3_600_000), pending: 3, online: false });
    expect(view.phase).toBe("warning");
    const next = await enqueue(db, { kind: "sync.ping", payload: 4 }, () => new Date(T0 + 30 * 3_600_000));
    expect(next.seq).toBe(4);
  });
});

describe("the PC date set back during an outage", () => {
  it("stays blocked, and one successful sync unblocks it", async () => {
    const db = new PosLocalDb(name());
    const T0 = Date.parse("2026-12-10T08:00:00.000Z");
    const H = 3_600_000;
    await setMeta(db, "lastSyncAt", new Date(T0).toISOString());
    await enqueue(db, { kind: "sync.ping", payload: "ok at 71 h" }, () => new Date(T0 + 71 * H));
    // 73 h later somebody sets the date back to 1 h after the last sync.
    await expect(enqueue(db, { kind: "sync.ping", payload: "x" }, () => new Date(T0 + 73 * H))).rejects.toBeInstanceOf(OfflineBlockedError);
    await expect(enqueue(db, { kind: "sync.ping", payload: "y" }, () => new Date(T0 + 1 * H))).rejects.toBeInstanceOf(OfflineBlockedError);

    // The connection returns (the clock is still wrong): the round completes and the till is writable again.
    const s = server();
    await new SyncEngine(db, s.t, { now: () => new Date(T0 + 1 * H) }).syncOnce();
    await enqueue(db, { kind: "sync.ping", payload: "after sync" }, () => new Date(T0 + 1 * H));
    expect(await pendingCount(db)).toBe(1);
  });
});
```
(The first `enqueue` at 71 h is also what proves the 60–72 h band still accepts work. The queue pending count at the end is 1: "ok at 71 h" is sent by the engine round, "after sync" is new.)

- [ ] **Step 2: Run; fix the code, not the test, if one fails**

```bash
npx vitest run src/lib/offline/__tests__/hardening.test.ts
```
Expected: PASS (4 tests). If the deployment test fails on "cannot open database version", the new `PosLocalDb` is missing an additive `version(n)`; if the clock test fails at the last `enqueue`, the engine is not writing `lastSyncAt` through `ratchetClock` (Task 8, Step 5.6).

- [ ] **Step 3: Commit**

```bash
git add -A && git commit -m "test(offline): killed push, deployment mid-outage, clock set back

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"
```

---

## Task 15: Review of both branches

One review pass over `git diff <stage-1-head>...HEAD` in both worktrees (same brief as the Stage 0 and 1A reviews), plus these questions:
1. **Can a blocked till still write?** Search for every `db.outbox.add`, `db.outbox.put` and `.bulkAdd(` outside `enqueue`: there must be none. Does any caller catch the error and carry on as if the write happened (`recordSale`, sale dialog, `enqueue` in the sync context)? Is `offline_blocked` mapped to text everywhere a write can be refused?
2. **Can the block get stuck?** After a real sync with a wrong PC clock (set back, set forward), is `lastSyncAt` always ≥ `clockSeenAt`? Can a failed round leave the till blocked while online (a `problem` of kind `server` for 72 h is *meant* to block; confirm the banner says so and "Try to sync" works).
3. **Rescue:** can a cashier reach the upload (UI hidden, server `requirePosRole("manager")`)? Can a file from store A be applied to store B (`wrong_store`, `unknown_device`)? Is every operation attributed to the source till, never to the uploader? Does a slice that answers `retry` stop the upload? Is the body limit enforced before parsing?
4. **Alerts:** can a level fire twice in one outage (cron overlap, heartbeat reset racing a cron tick)? Can a closed shop be texted? Is `sms_sent` ≤ 2 always? Does `afterHeartbeat` run for a heartbeat that did NOT store (error path)? Does anything in `afterHeartbeat` / `afterPush` throw into the request?
5. **Privacy:** the cached stats hold profit: confirm the roles check, and that sign-out deletes `page-shells`. The rescue file holds customers' names and amounts: it is saved to the PC's Downloads folder; the plan accepts that (spec §12) but the filename and toast must not leak totals.
6. **Migration:** purely additive, idempotent on re-run, no default that rewrites a large table (the `ADD COLUMN ... DEFAULT` on `pos_devices` is a small table).

Fix what it finds; re-run both full suites (`npm test` on the server, `npx vitest run && npm run typecheck && npm run lint && npm run build` on the POS).

---

## Task 16: End-to-end check, spec and wiki

**Needs:** the migration applied and the server deployed, the cron job added (ask the user; do not do it yourself).

- [ ] **Step 1: Scripted checks** (production build, Chrome, installed PWA, signed in as owner; "offline" = DevTools → Network → Offline, or unplug; to make time pass use **Application → IndexedDB → `blink-pos:<store>` → meta** and edit `lastSyncAt` to an earlier time, then reload; this is the same value the till computes the age from). Server rows are read by the user with `select …` on `pos_devices`.

| # | Do | See |
|---|---|---|
| 1 | Go offline, make 3 sales | Pill "Offline · 3 waiting", one toast, everything works. |
| 2 | Set meta `lastSyncAt` to 13 h ago, reload (still offline) | Amber banner "Offline for 13 h · Records saved only on this PC: 3"; pill "Offline 13 h · 3 waiting". Banner is back after locking and unlocking. |
| 3 | Set `lastSyncAt` to 61 h 40 min ago | Red banner "Selling stops in 10 h 20 min", the minutes tick down by themselves; pill "Stops in …". Sales still work. |
| 4 | Set `lastSyncAt` to 73 h ago | Red blocked banner with "Try to sync" and "Download rescue file". Try to sell: toast "This till has been offline too long…", no receipt number used (the next allowed sale continues the old counter). Open `/reports/history`/this till's sales and reprint a receipt: works. |
| 5 | "Download rescue file" | A `blink-rescue-till1-….json` with `ops_count` = waiting records, `format` `blink-pos-rescue`. |
| 6 | Online again, press "Try to sync" | Banner and pill return to normal at once; the 3 sales are on the server once each; selling works again. |
| 7 | Repeat 1–5 on a second PC/profile ("till B") and keep it offline. On till A (online, owner) open `/settings/sync` → "Upload a rescue file", choose B's file | Progress, then "Done. New: 3 …". `pos_sales` has B's sales with B's receipt numbers (`2-…`) and `device_id` of B. Upload the same file again: "New: 0. Already had: 3". Now bring B online: its queue ends "sent", nothing doubled. |
| 8 | Sign in as a cashier on A, open `/settings/sync` | No "Upload a rescue file" card; "Download rescue file" is there. |
| 9 | Windows clock: with till B offline and its `lastSyncAt` 13 h old, set the PC date back 2 days | Banner stays (age does not shrink). Set 80 h offline, then set the date back: still blocked. Reconnect and sync with the wrong date: unblocked. Restore the date. |
| 10 | Two tills: A and B offline, both sell the same product, then both reconnect | Both sales on the server with `1-…` and `2-…` numbers; stock = sum of both; B's banner and A's stay independent. |
| 11 | Kill the tab (Task Manager → end the Chrome tab) while 50 records are being pushed, reopen | After the next sync every record is on the server exactly once (`select count(*), count(distinct client_id) from pos_sales where …`). |
| 12 | Deploy a new build (user) while a till is offline with waiting records | Reload online: the till shows the new build, the waiting records are still listed in the sync centre and arrive once. |
| 13 | Close the POS window cleanly with an empty queue; wait 3 h | `closed_cleanly = true` for the till; the cron raises nothing. Kill the browser from Task Manager instead (no beacon): after 12 open-hours of silence the 12 h alert arrives (to test quickly: `update pos_devices set last_seen_at = now() - interval '13 hours', quiet_open_min = 12*60 where id = …`, then run `curl -X POST …/cron/pos-offline-check -H "x-cron-secret: …"`). |
| 14 | The same with `last_seen_at = now() - interval '61 hours', quiet_open_min = 200`; then `'73 hours'` | A notification each (in the Blink app and the POS bell), one SMS at 61 h and one at 73 h, in the language the till last used; running the cron again sends nothing; `alert_state` is `blocked`, `sms_sent` is 2. |
| 15 | Bring that till online and let it sync | Within ~30 s: `alert_state = none`, `sms_sent = 0`; a bell notification "Till 2 synced N records" (no push); if the sales were flagged, an app notification "N records need your review" opening the review list. |
| 16 | Set the store's opening hours so it is closed now, repeat 13 with a quiet 13 h | No alert until the first cron tick after opening. |
| 17 | Offline, open `/stats` (after one online visit) | "Offline. Showing the last figures from …" plus the card "Sold on this PC today" matching the till's sales. As a cashier: no cached figures. |
| 18 | Switch the POS to French, then Arabic | Banners, pill, rescue texts, stats texts in each language, right-to-left in Arabic, nothing overflowing. |

- [ ] **Step 2: Spec** — in `docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md`: §7, after the table, add "The last warning starts 12 h before the block. The clock rule: the till keeps the latest clock reading it has seen; a successful sync stamps `lastSyncAt` with the larger of the clock and that reading." §9, add "A till is presumed offline after 20 minutes without contact unless it closed cleanly with nothing waiting. The 12 h warning counts only silence while the store is open (24 h when nothing was waiting); the 60 h and 72 h levels use the wall clock plus 2 h of open-time silence; nothing is announced while the store is closed. 'Bell only' means a notification without a push." §13, replace the Playwright sentence by "Covered by unit tests and scripted manual checks (login is a phone OTP and blink-server needs the cloud database); see the Stage 4 plan, Task 16."

- [ ] **Step 3: Wiki** — `~/Documents/Obsidian Vault/blink/wiki/entities/blink-pos.md`: what Stage 4 added (phase machine, guard in `enqueue`, rescue file format and endpoint, cron + alert rules, `pos_devices` outage columns, offline stats), the decisions list; append one line to `wiki/log.md`.

- [ ] **Step 4: Report to the user:** checklist results (any line that failed, with what was seen), that the migration `20261208120000_pos_offline_alerts.sql` must be applied and the cron `*/15 * * * *` added, and that both branches are committed locally, not pushed, not deployed.

---

## Self-review (done while writing)

- **Spec coverage (stage 4 row of §11 and the task list):** 12 h / 60 h / 72 h states → Tasks 7, 8, 10, 11; 500 waiting → Tasks 7, 11; rescue file → Tasks 5, 12; closing beacon → Tasks 4, 10; cron + app/bell/SMS alerts, once per outage, reset at sync, "synced N", review notification → Tasks 2–4; owner language → heartbeat `lang` (Tasks 4, 8); opening hours → Task 2 (`nextQuietOpenMin`, tests "overnight" and "weekend"); offline stats → Task 13; hardening (two tills, clock skew, new deployment, killed tab) → Tasks 6, 14, 16; translations → Task 9. Spec §8 "shown again at each unlock" is met because the banner is mounted in `MainLayout` and never dismissible.
- **Names checked across tasks:** `AlertLevel` values `none | warned | last_warning | blocked` match the migration constraint; `heartbeatPatch`, `outageIsOver`, `OUTAGE_RESET`, `countBacklog`, `syncedNote`, `reviewDue`, `offlineText/syncedText/reviewText` (Task 2) are what `pos-offline-notify.ts` imports (Tasks 3, 4); `AlertDeps`, `Candidate`, `SyncDeps`, `afterHeartbeat`, `afterPush`, `afterRescueReview`, `liveSyncDeps`, `loadPrevDevice` match the route imports; the rescue wire fields (`file_id, store_id, device_id, uploader_device_id, clock_skew_ms, ops`) match between `posSyncRescueBody` (server) and `postRescue` (POS); meta keys `lastSyncAt, clockSeenAt, clockSkewMs, limits` are written by the engine/guard and read by `readClockMeta`/`buildRescueFile`; `OfflineView` is what `useSync().offline`, the banner and the pill read; `offline_blocked` is both the error message and the `known` key in `pos-page-client.tsx`.
- **Known limits, stated:** a PC off for more than 72 h refuses writes until its first round completes; with the PC clock behind the kept reading after a sync the age stays 0 until the clock catches up; the closing beacon of one tab can mark a till "closed" while another tab of the same store still runs (corrected by the next heartbeat, and the cron needs hours of silence anyway); a store with no opening hours is treated as always open; SMS language is the language of the till, not a per-owner setting; the cron looks at at most 1000 tills per tick; rescue upload covers the operation kinds the server has handlers for, so a file from a newer POS with an unknown kind comes back `rejected: unknown_kind` for those records (they stay in the file).
