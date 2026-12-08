# Blink POS Offline — Stage 0 (Foundations) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Blink POS the plumbing for offline work: an installable app shell, a local database, an operation queue that syncs to blink-server exactly once, and a status pill + sync centre. No business screen is converted in this stage.

**Architecture:** The browser keeps a Dexie (IndexedDB) database per store with an `outbox` of operations. A sync engine pushes them in order to `POST /pos/sync/push` (idempotent on a client `op_id`), then pulls changed rows from `GET /pos/sync/pull`. The browser reaches blink-server through same-origin `/sync-api/*` route handlers so the POS token stays an httpOnly cookie. A Serwist service worker caches the app shell.

**Tech Stack:** Next.js 15 (App Router), Serwist 9, Dexie 4, Vitest + fake-indexeddb (POS); Hono + `@hono/zod-openapi`, Supabase service role, `node:test` (blink-server).

**Spec:** `safwanPos/docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md`

---

## Scope of this stage

In:
- Service worker, offline fallback page, install button (Tasks 1–2, including the spike the spec requires).
- Server: migration, sync rules, `push` / `pull` / `heartbeat` / `devices` routes (Tasks 3–7).
- POS: local DB, outbox, transport, engine, bridge, status pill, sync centre (Tasks 8–15).
- One real operation kind, `sync.ping`, and two pulled tables, `staff` and `settings`, so the whole pipe is exercised end to end.

Deferred (named so nobody builds them here):
- Review list endpoints and UI, charged-price sales, offline PIN → **Stage 1**.
- Paging of `pull` (Stage 0 tables are tiny) → **Stage 1**, with products.
- "Depends on a rejected operation" rule → **Stage 1**, with the first operations that depend on each other.
- 12 h / 60 h / 72 h states, rescue file, cron alerts, SMS → **Stage 4**. Stage 0 only stores the limits the heartbeat returns.
- Automated browser tests (Playwright) → **Stage 1**. Stage 0 ends with a manual checklist (Task 16).

Two deliberate differences from the spec, already written back into it:
- The bridge lives at **`/sync-api/*`, not `/api/sync/*`**. `src/middleware.ts` skips `/api`, and only the middleware refreshes the 12 h access token. A till left open for days would get 401 on `/api`.
- A locked till (PIN screen) **keeps syncing**: the three sync endpoints are added to `allowedWhileLocked`.

## Ground rules

- **Branches / worktrees.** Never work in `~/safwanPos` or `~/blink-server` directly (other sessions have work there).
  ```bash
  git -C ~/safwanPos fetch origin && git -C ~/safwanPos worktree add ~/safwanPos-wt/pos-offline -b feat/pos-offline origin/feat/blink-pos
  git -C ~/blink-server fetch origin && git -C ~/blink-server worktree add ~/blink-server-wt/pos-offline -b feat/pos-offline origin/main
  cd ~/safwanPos-wt/pos-offline && npm ci
  cd ~/blink-server-wt/pos-offline && npm ci
  ```
  Below, **POS** = `~/safwanPos-wt/pos-offline`, **SERVER** = `~/blink-server-wt/pos-offline`.
- **Never** run DDL on the cloud database, push, or deploy. The user applies the migration and deploys.
- Do not touch `~/blink` (mobile app).
- POS UI text: every key in `en`, `fr` and `ar`. No physical Tailwind classes (`ml-`, `pr-`, `left-`…): `rtl-classes.test.ts` fails the build; use `ms-`, `pe-`, `start-`.
- Commit after each task, on the feature branch only.

## File map

**SERVER**
| File | Responsibility |
|---|---|
| `supabase/migrations/20261206120000_pos_offline_sync.sql` | Tables `pos_devices`, `pos_sync_ops`, `pos_sync_issues`, `pos_tombstones`; `pos_device_register`; tombstone trigger |
| `src/db/schema/pos.ts` (append) | Drizzle mirror of the four tables |
| `src/lib/pos-sync.ts` + `.test.ts` | Pure rules: clock correction, cursor, limits, `runOps` |
| `src/lib/pos-sync-store.ts` | DB side of `runOps` (claim / finish / release) and device registration |
| `src/lib/pos-sync-handlers.ts` | Operation handlers by kind (`sync.ping`) |
| `src/lib/pos-sync-pull.ts` | Pull table registry (`staff`, `settings`) |
| `src/validators/pos-sync.ts` | Zod schemas |
| `src/routes/pos/sync/index.ts` | `push`, `pull`, `heartbeat`, `devices` |
| `src/routes/pos/index.ts`, `src/lib/pos-auth.ts`, `src/config/env.ts`, `src/routes/pos/README.md` | Mount, lock allow-list, env, docs |

**POS**
| File | Responsibility |
|---|---|
| `src/app/sw.ts`, `next.config.ts`, `tsconfig.json`, `.gitignore`, `eslint.config.mjs` | Service worker |
| `src/app/~offline/page.tsx` | "Needs internet" fallback |
| `src/lib/offline/types.ts` | Wire + local types |
| `src/lib/offline/db.ts` | Dexie database, meta helpers |
| `src/lib/offline/outbox.ts` | `enqueue`, `pendingOps`, `applyResults` |
| `src/lib/offline/transport.ts` | `fetch` wrapper for `/sync-api/*`, error classes |
| `src/lib/offline/engine.ts` | `SyncEngine`, `nextDelay`, `startSyncLoop` |
| `src/lib/offline/__tests__/*.test.ts` | Vitest |
| `src/lib/blink/sync-proxy.ts`, `src/app/sync-api/{push,pull,beat}/route.ts` | Bridge |
| `src/middleware.ts` | `/sync-api` + `/~offline` handling |
| `src/context/sync-context.tsx` | `SyncProvider`, `useSync` |
| `src/components/sync/sync-pill.tsx`, `sync-centre.tsx`, `use-install-prompt.ts` | UI |
| `src/app/settings/sync/page.tsx`, `actions.ts` | Sync centre page, device list / rename |
| `src/locales/{en,fr,ar}/sync.json`, `src/lib/i18n.ts`, `src/lib/nav-model.ts`, `src/locales/*/sidebar.json` | Text and navigation |

---

## Task 1: Service worker and offline fallback (POS)

**Files:**
- Modify: `package.json`, `next.config.ts`, `tsconfig.json`, `.gitignore`, `eslint.config.mjs`, `src/middleware.ts`
- Create: `src/app/sw.ts`, `src/app/~offline/page.tsx`

- [ ] **Step 1: Install**

```bash
cd ~/safwanPos-wt/pos-offline
npm i @serwist/next@^9 && npm i -D serwist@^9
```

- [ ] **Step 2: Write the service worker** — `src/app/sw.ts`

```ts
import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { NetworkOnly, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // Sync calls must never be answered from a cache: a cached "pull" would look like a successful sync.
    { matcher: ({ url }) => url.pathname.startsWith("/sync-api/"), handler: new NetworkOnly() },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [{ url: "/~offline", matcher: ({ request }) => request.destination === "document" }],
  },
});

serwist.addEventListeners();
```

If `@serwist/next` 9 exports differ from the above, follow <https://serwist.pages.dev/docs/next/getting-started> and keep the two behaviours: `NetworkOnly` for `/sync-api/` first, `/~offline` as the document fallback.

- [ ] **Step 3: Wire Next** — in `next.config.ts`, add the import at the top and replace the last line.

```ts
import { randomUUID } from "node:crypto";
import withSerwistInit from "@serwist/next";
```

```ts
const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  // `next dev` uses Turbopack, which Serwist does not support: test offline with `npm run build && npm start`.
  disable: process.env.NODE_ENV === "development",
  // Pages are dynamic (the root layout reads cookies), so the fallback is fetched when the worker installs.
  additionalPrecacheEntries: [{ url: "/~offline", revision: process.env.VERCEL_GIT_COMMIT_SHA ?? randomUUID() }],
});

export default withSerwist(nextConfig);
```

- [ ] **Step 4: TypeScript, git, lint**

`tsconfig.json`: `"lib": ["dom", "dom.iterable", "esnext", "webworker"]`, add `"types": ["@serwist/next/typings"]` to `compilerOptions`, and `"exclude": ["node_modules", "public/sw.js"]`.

`.gitignore`, append:
```
# serwist
/public/sw*.js
/public/swe-worker*.js
```

`eslint.config.mjs`, add `"public/sw*.js"` and `"public/swe-worker*.js"` to the `ignores` array.

- [ ] **Step 5: The fallback page** — `src/app/~offline/page.tsx`

```tsx
"use client";

import Image from "next/image";
import Link from "next/link";
import { WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** Shown by the service worker when a page that needs the server is opened without internet. */
export default function OfflinePage() {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
      <Image src="/blink-logo.png" alt="Blink POS" width={96} height={96} priority />
      <WifiOff className="h-8 w-8 text-muted-foreground" aria-hidden />
      <h1 className="font-poppins text-xl font-semibold">{t("sync.offline_page.title")}</h1>
      <p className="max-w-sm text-sm text-muted-foreground">{t("sync.offline_page.body")}</p>
      <div className="flex gap-2">
        <Button onClick={() => window.location.reload()}>{t("sync.offline_page.retry")}</Button>
        <Button variant="outline" asChild>
          <Link href="/pos">{t("sync.offline_page.till")}</Link>
        </Button>
      </div>
    </main>
  );
}
```

(The `sync.*` keys are added in Task 13; until then the keys render as text, which is fine for this task.)

- [ ] **Step 6: Let the worker fetch the fallback while signed out** — `src/middleware.ts`

```ts
const PUBLIC_PATHS = ["/login", "/signup", "/auth/handoff", "/auth/callback", "/scan", "/~offline"];
```

- [ ] **Step 7: Verify**

```bash
npm run typecheck && npm run lint && npm run build
ls public/sw.js
npm start
```
Expected: build passes, `public/sw.js` exists. Open `http://localhost:3100` in Chrome, sign in, DevTools → Application → Service workers shows `sw.js` **activated**. DevTools → Network → **Offline**, open `http://localhost:3100/reports` in a new tab → the "needs internet" page renders (not Chrome's dinosaur).

- [ ] **Step 8: Commit**

```bash
git add -A && git commit -m "feat(offline): service worker, offline fallback page"
```

---

## Task 2: Spike — prove the app shell works offline (POS)

The spec makes this a gate: the later stages convert pages to "thin" pages read from the local DB, and that only works if Next.js serves them from the cache. This task changes no production code; it produces a results file and a go / no-go.

**Files:**
- Create (temporary): `src/app/offline-lab/page.tsx`, `src/app/offline-lab/[id]/page.tsx`
- Create: `docs/superpowers/specs/2026-12-05-pos-offline-spike-results.md`

- [ ] **Step 1: Two throwaway thin pages**

`src/app/offline-lab/page.tsx`
```tsx
import Link from "next/link";

export default function Lab() {
  return (
    <main className="p-6">
      <h1>offline-lab index</h1>
      <ul>
        <li><Link href="/offline-lab/a1">a1</Link></li>
        <li><Link href="/offline-lab/b2">b2</Link></li>
        <li><Link href="/offline-lab/never-visited">never-visited</Link></li>
      </ul>
    </main>
  );
}
```

`src/app/offline-lab/[id]/page.tsx`
```tsx
"use client";

import { useParams } from "next/navigation";

/** Thin page: nothing from the server depends on the id. */
export default function LabDetail() {
  const { id } = useParams<{ id: string }>();
  return <main className="p-6"><h1>offline-lab detail: {id}</h1></main>;
}
```

- [ ] **Step 2: Run the five experiments** with `npm run build && npm start`, Chrome, signed in. Before each, DevTools → Application → Storage → "Clear site data", reload twice online (the second load is controlled by the worker), then go offline in DevTools → Network.

| # | Experiment | Pass when |
|---|---|---|
| 1 | Online: open `/offline-lab`. Offline: close the tab, open `/offline-lab` again. | Page renders. |
| 2 | Online: open `/offline-lab`, hover the links. Offline: click `a1`. | Detail renders with "a1" (client navigation). |
| 3 | Online: open `/offline-lab/a1` directly. Offline: open `/offline-lab/a1` in a new tab. | Detail renders. |
| 4 | Offline: open `/offline-lab/never-visited` in a new tab (never loaded online). | Record what happens. Expected: the fallback page. This is the case Stage 1 must solve for detail pages. |
| 5 | Online: in the Console run `indexedDB.open("lab").onsuccess = e => console.log("ok")`. Change any text in `offline-lab/page.tsx`, rebuild, restart, reload twice. | New text shows; DevTools → Application → IndexedDB still lists `lab`. |

- [ ] **Step 3: If 4 shows the fallback**, try the fix once: in `src/app/sw.ts`, before the `NetworkOnly` rule, add a rule that answers any `/offline-lab/<id>` document request with the cached `/offline-lab/a1` response when the network fails, and repeat experiment 4.

```ts
    {
      matcher: ({ request, url }) => request.destination === "document" && /^\/offline-lab\/[^/]+$/.test(url.pathname),
      handler: async ({ request }) => {
        try {
          return await fetch(request);
        } catch {
          const cache = await caches.open("pages");
          const keys = await cache.keys();
          const shell = keys.find((k) => /\/offline-lab\/[^/]+$/.test(new URL(k.url).pathname));
          const hit = shell && (await cache.match(shell));
          return hit ?? Response.error();
        }
      },
    },
```
Pass when the detail page renders and shows "never-visited" (the id comes from the URL on the client). Note the real cache name from DevTools → Application → Cache storage if it is not `pages`.

- [ ] **Step 4: Write the results** to `docs/superpowers/specs/2026-12-05-pos-offline-spike-results.md`: one line per experiment (pass / fail, what was seen, cache names), the Serwist and Next versions, and one of:
- **GO** — 1, 2, 3, 5 pass, and 4 passes with or without the Step 3 rule.
- **NO-GO** — any of 1, 2, 3, 5 fails. **Stop here and report to the user**; the spec's fallback (a separate client-only bundle for offline routes) must be designed before Stage 1. Tasks 3–15 are still valid and may continue.

- [ ] **Step 5: Remove the lab and commit**

```bash
rm -r src/app/offline-lab
git checkout src/app/sw.ts   # drop the Step 3 rule; Stage 1 re-adds it per real route
git add -A && git commit -m "docs(offline): app-shell spike results"
```

---

## Task 3: Migration (SERVER)

**Files:**
- Create: `supabase/migrations/20261206120000_pos_offline_sync.sql`
- Modify: `src/db/schema/pos.ts` (append)

- [ ] **Step 1: Write the migration**

```sql
-- Blink POS — offline mode, stage 0 (routes/pos/sync, rules in src/lib/pos-sync.ts).
--   pos_devices     one row per till (browser install) of a store
--   pos_sync_ops    every operation a till pushed, by its client op_id (idempotency)
--   pos_sync_issues operations the owner must look at (filled from stage 1)
--   pos_tombstones  ids of deleted rows, so tills can drop them from their local copy
-- Service-role only, like every pos_* table (RLS on, no policies).

CREATE TABLE IF NOT EXISTS public.pos_devices (
  id uuid PRIMARY KEY,                       -- generated on the till
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  code integer NOT NULL,                     -- 1, 2, 3… per store; prefixes offline receipt numbers
  name text NOT NULL,
  user_agent text,
  app_version text,
  last_seen_at timestamptz,
  last_sync_at timestamptz,
  pending_count integer NOT NULL DEFAULT 0,
  oldest_pending_at timestamptz,
  closed_cleanly boolean NOT NULL DEFAULT false,
  alert_state text NOT NULL DEFAULT 'none',
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pos_devices_store_code_key UNIQUE (store_id, code)
);
CREATE INDEX IF NOT EXISTS idx_pos_devices_store ON public.pos_devices (store_id);

CREATE TABLE IF NOT EXISTS public.pos_sync_ops (
  op_id uuid PRIMARY KEY,                    -- generated on the till
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES public.pos_devices(id) ON DELETE CASCADE,
  seq bigint NOT NULL,
  kind text NOT NULL,
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL CHECK (status IN ('processing', 'applied', 'review', 'rejected')),
  result jsonb,
  staff_id uuid REFERENCES public.pos_staff(id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pos_sync_ops_device ON public.pos_sync_ops (store_id, device_id, seq);

CREATE TABLE IF NOT EXISTS public.pos_sync_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id uuid NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  device_id uuid REFERENCES public.pos_devices(id) ON DELETE SET NULL,
  op_id uuid REFERENCES public.pos_sync_ops(op_id) ON DELETE CASCADE,
  kind text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('info', 'review', 'rejected')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolved_at timestamptz,
  resolved_by_staff_id uuid REFERENCES public.pos_staff(id) ON DELETE SET NULL,
  resolved_by_user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pos_sync_issues_open ON public.pos_sync_issues (store_id, created_at DESC) WHERE resolved_at IS NULL;

-- No FK on store_id: a store delete cascades into the tracked tables, and the trigger
-- below would then insert a row pointing at the store being deleted.
CREATE TABLE IF NOT EXISTS public.pos_tombstones (
  id bigserial PRIMARY KEY,
  store_id uuid NOT NULL,
  table_name text NOT NULL,
  row_id uuid NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pos_tombstones_store ON public.pos_tombstones (store_id, deleted_at);

DROP TRIGGER IF EXISTS trg_pos_devices_updated_at ON public.pos_devices;
CREATE TRIGGER trg_pos_devices_updated_at BEFORE UPDATE ON public.pos_devices
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS trg_pos_sync_issues_updated_at ON public.pos_sync_issues;
CREATE TRIGGER trg_pos_sync_issues_updated_at BEFORE UPDATE ON public.pos_sync_issues
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

ALTER TABLE public.pos_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_sync_ops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_sync_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_tombstones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pos_devices, public.pos_sync_ops, public.pos_sync_issues, public.pos_tombstones FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.pos_tombstones_id_seq FROM anon, authenticated;

-- ─── pos_tombstone: remember a deleted row (any table with id + store_id) ──
CREATE OR REPLACE FUNCTION public.pos_tombstone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  INSERT INTO pos_tombstones (store_id, table_name, row_id) VALUES (OLD.store_id, TG_TABLE_NAME, OLD.id);
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_pos_staff_tombstone ON public.pos_staff;
CREATE TRIGGER trg_pos_staff_tombstone AFTER DELETE ON public.pos_staff
  FOR EACH ROW EXECUTE FUNCTION public.pos_tombstone();

-- ─── pos_device_register: known till -> itself; new till -> next code of the store ──
CREATE OR REPLACE FUNCTION public.pos_device_register(
  p_store_id uuid, p_device_id uuid, p_user_agent text, p_app_version text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v pos_devices%ROWTYPE;
  v_code integer;
BEGIN
  SELECT * INTO v FROM pos_devices WHERE id = p_device_id;
  IF NOT FOUND THEN
    -- One registration per store at a time, so two new tills never get the same code.
    PERFORM pg_advisory_xact_lock(hashtextextended('pos_devices:' || p_store_id::text, 0));
    SELECT COALESCE(MAX(code), 0) + 1 INTO v_code FROM pos_devices WHERE store_id = p_store_id;
    INSERT INTO pos_devices (id, store_id, code, name, user_agent, app_version)
    VALUES (p_device_id, p_store_id, v_code, 'Till ' || v_code, p_user_agent, p_app_version)
    ON CONFLICT (id) DO NOTHING;
    SELECT * INTO v FROM pos_devices WHERE id = p_device_id;
  END IF;
  IF v.store_id <> p_store_id THEN
    RAISE EXCEPTION 'device_store_mismatch';
  END IF;
  RETURN jsonb_build_object('id', v.id, 'code', v.code, 'name', v.name, 'retired', v.retired_at IS NOT NULL);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.pos_device_register(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_device_register(uuid, uuid, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
```

- [ ] **Step 2: Test it on a throwaway Postgres** (never the cloud DB). The old scratch-DB script is gone; this self-contained check stubs only what the migration needs.

```bash
D=$(mktemp -d) && /usr/local/bin/initdb -D "$D" -U postgres -A trust >/dev/null \
 && /usr/local/bin/pg_ctl -D "$D" -o "-p 55433 -k $D" -l "$D/log" start >/dev/null && sleep 1
P="/usr/local/bin/psql -h $D -p 55433 -U postgres -v ON_ERROR_STOP=1 -q"
$P -c "create role anon; create role authenticated; create role service_role;
create table stores(id uuid primary key default gen_random_uuid());
create table users(id uuid primary key default gen_random_uuid());
create table pos_staff(id uuid primary key default gen_random_uuid(), store_id uuid not null references stores(id) on delete cascade, name text);
create function update_updated_at() returns trigger language plpgsql as \$\$ begin new.updated_at = now(); return new; end \$\$;"
$P -f supabase/migrations/20261206120000_pos_offline_sync.sql
$P -f supabase/migrations/20261206120000_pos_offline_sync.sql   # runs twice without error
$P -At <<'SQL'
insert into stores(id) values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
select pos_device_register('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'ua', null)->>'code';
select pos_device_register('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'ua', null)->>'code';
select pos_device_register('00000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'ua', null)->>'name';
select pos_device_register('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000003', 'ua', null)->>'code';
insert into pos_staff(id, store_id, name) values ('20000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'A');
delete from pos_staff;
select table_name || ':' || row_id from pos_tombstones;
delete from stores where id = '00000000-0000-0000-0000-000000000001';
select count(*) from pos_devices;
SQL
/usr/local/bin/pg_ctl -D "$D" stop >/dev/null
```
Expected output, in order: `1`, `2`, `Till 1`, `1`, `pos_staff:20000000-0000-0000-0000-000000000001`, `1`.
Then one more check for the mismatch (start the server again or run before stopping): `select pos_device_register('00000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'ua', null);` → `ERROR: device_store_mismatch`.

- [ ] **Step 3: Drizzle mirror** — append to `src/db/schema/pos.ts` (add `bigint` and `bigserial` to the `drizzle-orm/pg-core` import).

```ts
// ─── Offline sync (20261206120000_pos_offline_sync.sql) ─────────────
export const posDevices = pgTable(
  "pos_devices",
  {
    id: uuid("id").primaryKey(),
    storeId: storeId(),
    code: integer("code").notNull(),
    name: text("name").notNull(),
    userAgent: text("user_agent"),
    appVersion: text("app_version"),
    lastSeenAt: ts("last_seen_at"),
    lastSyncAt: ts("last_sync_at"),
    pendingCount: integer("pending_count").notNull().default(0),
    oldestPendingAt: ts("oldest_pending_at"),
    closedCleanly: boolean("closed_cleanly").notNull().default(false),
    alertState: text("alert_state").notNull().default("none"),
    retiredAt: ts("retired_at"),
    ...timestamps,
  },
  (t) => [index("idx_pos_devices_store").on(t.storeId), unique("pos_devices_store_code_key").on(t.storeId, t.code)]
);

export const posSyncOps = pgTable(
  "pos_sync_ops",
  {
    opId: uuid("op_id").primaryKey(),
    storeId: storeId(),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => posDevices.id, { onDelete: "cascade" }),
    seq: bigint("seq", { mode: "number" }).notNull(),
    kind: text("kind").notNull(),
    occurredAt: ts("occurred_at").notNull(),
    receivedAt: ts("received_at").notNull().defaultNow(),
    status: text("status").notNull(),
    result: jsonb("result"),
    staffId: staffRef(),
    actorUserId: actorRef(),
  },
  (t) => [index("idx_pos_sync_ops_device").on(t.storeId, t.deviceId, t.seq)]
);

export const posSyncIssues = pgTable("pos_sync_issues", {
  id: uuid("id").primaryKey().defaultRandom(),
  storeId: storeId(),
  deviceId: uuid("device_id").references(() => posDevices.id, { onDelete: "set null" }),
  opId: uuid("op_id").references(() => posSyncOps.opId, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  severity: text("severity").notNull(),
  details: jsonb("details").notNull().default(sql`'{}'::jsonb`),
  resolvedAt: ts("resolved_at"),
  resolvedByStaffId: staffRef("resolved_by_staff_id"),
  resolvedByUserId: actorRef("resolved_by_user_id"),
  ...timestamps,
});

export const posTombstones = pgTable(
  "pos_tombstones",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    storeId: uuid("store_id").notNull(),
    tableName: text("table_name").notNull(),
    rowId: uuid("row_id").notNull(),
    deletedAt: ts("deleted_at").notNull().defaultNow(),
  },
  (t) => [index("idx_pos_tombstones_store").on(t.storeId, t.deletedAt)]
);
```

- [ ] **Step 4: Typecheck and commit**

```bash
npm run typecheck
git add -A && git commit -m "feat(pos-sync): devices, sync ops, issues, tombstones (migration + schema)"
```

---

## Task 4: Sync rules (SERVER, pure, test first)

**Files:**
- Create: `src/lib/pos-sync.ts`, `src/lib/pos-sync.test.ts`

- [ ] **Step 1: Write the failing tests** — `src/lib/pos-sync.test.ts`

```ts
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { correctOccurredAt, offlineLimits, pullCursor, runOps, type OpOutcome, type RunDeps, type SyncOp } from "./pos-sync";

const op = (seq: number, kind = "sync.ping"): SyncOp => ({
  op_id: `00000000-0000-4000-8000-00000000000${seq}`,
  seq,
  kind,
  occurred_at: "2026-12-06T10:00:00.000Z",
  payload: { n: seq },
});

function deps(over: Partial<RunDeps> = {}): RunDeps & { log: string[] } {
  const log: string[] = [];
  return {
    log,
    serverNow: new Date("2026-12-06T10:00:30.000Z"),
    deviceNow: "2026-12-06T10:00:30.000Z",
    handlers: {
      "sync.ping": async (_ctx, payload) => {
        log.push(`run:${(payload as { n: number }).n}`);
        return { status: "applied", result: { ok: true } };
      },
    },
    ctx: { storeId: "s", deviceId: "d", staffId: null, actorUserId: "u" },
    claim: async () => ({ state: "new" }),
    finish: async (o, outcome) => void log.push(`finish:${o.seq}:${outcome.status}`),
    release: async (o) => void log.push(`release:${o.seq}`),
    ...over,
  };
}

describe("pos-sync", () => {
  it("leaves a time alone when the till clock is right, and shifts it when the clock is wrong", () => {
    const server = new Date("2026-12-06T10:00:00.000Z");
    assert.equal(correctOccurredAt("2026-12-06T09:00:00.000Z", "2026-12-06T10:00:20.000Z", server), "2026-12-06T09:00:00.000Z");
    // Till is one day behind: a sale "an hour ago" on the till is an hour ago for real.
    assert.equal(correctOccurredAt("2026-12-05T09:00:00.000Z", "2026-12-05T10:00:00.000Z", server), "2026-12-06T09:00:00.000Z");
  });
  it("never records a time in the future or an unreadable time", () => {
    const server = new Date("2026-12-06T10:00:00.000Z");
    assert.equal(correctOccurredAt("2026-12-06T10:01:00.000Z", "2026-12-06T10:00:00.000Z", server), server.toISOString());
    assert.equal(correctOccurredAt("nonsense", "2026-12-06T10:00:00.000Z", server), server.toISOString());
    assert.equal(correctOccurredAt("2026-12-06T09:00:00.000Z", "nonsense", server), "2026-12-06T09:00:00.000Z");
  });
  it("starts the next pull a little before this one began", () => {
    assert.equal(pullCursor(new Date("2026-12-06T10:00:10.000Z")), "2026-12-06T10:00:05.000Z");
  });
  it("reads the offline limits, with safe defaults", () => {
    assert.deepEqual(offlineLimits({}), { warn_h: 12, block_h: 72 });
    assert.deepEqual(offlineLimits({ POS_OFFLINE_WARN_H: "6", POS_OFFLINE_BLOCK_H: "24" }), { warn_h: 6, block_h: 24 });
    assert.deepEqual(offlineLimits({ POS_OFFLINE_WARN_H: "80", POS_OFFLINE_BLOCK_H: "24" }), { warn_h: 12, block_h: 72 });
    assert.deepEqual(offlineLimits({ POS_OFFLINE_WARN_H: "abc" }), { warn_h: 12, block_h: 72 });
  });
  it("runs operations in sequence order and records each one", async () => {
    const d = deps();
    const res = await runOps([op(2), op(1)], d);
    assert.deepEqual(d.log, ["run:1", "finish:1:applied", "run:2", "finish:2:applied"]);
    assert.deepEqual(res.map((r) => [r.op_id.slice(-1), r.status, r.duplicate]), [["1", "applied", false], ["2", "applied", false]]);
  });
  it("answers an operation it already has without running it again", async () => {
    const stored: OpOutcome = { status: "applied", result: { ok: true } };
    const d = deps({ claim: async (o) => (o.seq === 1 ? { state: "done", outcome: stored } : { state: "new" }) });
    const res = await runOps([op(1), op(2)], d);
    assert.deepEqual(d.log, ["run:2", "finish:2:applied"]);
    assert.equal(res[0].duplicate, true);
    assert.equal(res[0].status, "applied");
  });
  it("rejects a kind it does not know, for good", async () => {
    const d = deps();
    const res = await runOps([op(1, "nope")], d);
    assert.equal(res[0].status, "rejected");
    assert.equal(res[0].code, "unknown_kind");
    assert.deepEqual(d.log, ["finish:1:rejected"]);
  });
  it("on a crash, forgets that operation and asks the till to retry it and everything after it", async () => {
    const d = deps();
    d.handlers["boom"] = async () => {
      throw new Error("db down");
    };
    const res = await runOps([op(1), op(2, "boom"), op(3)], d);
    assert.deepEqual(res.map((r) => r.status), ["applied", "retry", "retry"]);
    assert.deepEqual(d.log, ["run:1", "finish:1:applied", "release:2"]);
  });
  it("stops at an operation another request is still working on", async () => {
    const d = deps({ claim: async (o) => (o.seq === 1 ? { state: "busy" } : { state: "new" }) });
    const res = await runOps([op(1), op(2)], d);
    assert.deepEqual(res.map((r) => r.status), ["retry", "retry"]);
    assert.deepEqual(d.log, []);
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `npx tsx --test src/lib/pos-sync.test.ts`
Expected: FAIL, `Cannot find module './pos-sync'`.

- [ ] **Step 3: Implement** — `src/lib/pos-sync.ts`

```ts
// Blink POS offline sync — pure rules (routes/pos/sync). No I/O here: the DB side is pos-sync-store.ts.

/** Operations per push request. */
export const SYNC_MAX_OPS = 50;
/** A "processing" row older than this was abandoned by a crashed request and may be taken over. */
export const PROCESSING_STALE_MS = 60_000;
/** The next pull starts this long before the previous one began, so a row committed meanwhile is not missed. */
export const PULL_OVERLAP_MS = 5_000;
/** A till clock within this distance of the server's is trusted as it is. */
const CLOCK_TOLERANCE_MS = 2 * 60_000;

export interface SyncOp {
  op_id: string;
  seq: number;
  kind: string;
  occurred_at: string;
  payload?: unknown;
}

export interface OpIssue {
  kind: string;
  severity: "info" | "review" | "rejected";
  details: Record<string, unknown>;
}

/** What a handler decides. `rejected` is final: the till must not send the operation again. */
export interface OpOutcome {
  status: "applied" | "review" | "rejected";
  result?: unknown;
  error?: string;
  code?: string;
  issues?: OpIssue[];
}

/** What the till gets back per operation. `retry` = nothing was recorded, send it again later. */
export interface OpResult {
  op_id: string;
  status: OpOutcome["status"] | "retry";
  duplicate: boolean;
  result?: unknown;
  error?: string;
  code?: string;
}

export interface OpContext {
  storeId: string;
  deviceId: string;
  /** The staff member unlocked on the till (null = the owner). */
  staffId: string | null;
  actorUserId: string;
  opId: string;
  /** When it happened, corrected for a wrong till clock. */
  occurredAt: string;
}

/**
 * Applies one operation. Return an outcome for anything decided (including `rejected`);
 * THROW only for a failure worth retrying (database unreachable…).
 * A handler may be called twice for the same op_id after a crash: it must be safe to repeat
 * (stage 1 handlers key their rows on a client id).
 */
export type OpHandler = (ctx: OpContext, payload: unknown) => Promise<OpOutcome>;

export type ClaimResult = { state: "new" } | { state: "done"; outcome: OpOutcome } | { state: "busy" };

export interface RunDeps {
  handlers: Record<string, OpHandler>;
  ctx: Omit<OpContext, "opId" | "occurredAt">;
  serverNow: Date;
  deviceNow: string;
  /** Reserve the op_id. `done` = already recorded; `busy` = another request is on it. */
  claim(op: SyncOp, occurredAt: string): Promise<ClaimResult>;
  finish(op: SyncOp, outcome: OpOutcome): Promise<void>;
  /** Undo a claim after a crash, so a retry starts clean. */
  release(op: SyncOp): Promise<void>;
}

/** The time an operation happened, shifted by how wrong the till clock is; never in the future. */
export function correctOccurredAt(occurredAt: string, deviceNow: string, serverNow: Date): string {
  const at = Date.parse(occurredAt);
  if (Number.isNaN(at)) return serverNow.toISOString();
  const device = Date.parse(deviceNow);
  const skew = Number.isNaN(device) ? 0 : serverNow.getTime() - device;
  const corrected = Math.abs(skew) < CLOCK_TOLERANCE_MS ? at : at + skew;
  return new Date(Math.min(corrected, serverNow.getTime())).toISOString();
}

export function pullCursor(startedAt: Date): string {
  return new Date(startedAt.getTime() - PULL_OVERLAP_MS).toISOString();
}

export interface OfflineLimits {
  warn_h: number;
  block_h: number;
}
const DEFAULT_LIMITS: OfflineLimits = { warn_h: 12, block_h: 72 };

/** Hours a till may stay offline (spec §7). Bad or inconsistent values fall back to 12 / 72. */
export function offlineLimits(e: { POS_OFFLINE_WARN_H?: string | number; POS_OFFLINE_BLOCK_H?: string | number }): OfflineLimits {
  const warn = e.POS_OFFLINE_WARN_H === undefined ? DEFAULT_LIMITS.warn_h : Number(e.POS_OFFLINE_WARN_H);
  const block = e.POS_OFFLINE_BLOCK_H === undefined ? DEFAULT_LIMITS.block_h : Number(e.POS_OFFLINE_BLOCK_H);
  const ok = Number.isFinite(warn) && Number.isFinite(block) && warn > 0 && block > warn;
  return ok ? { warn_h: warn, block_h: block } : { ...DEFAULT_LIMITS };
}

const toResult = (op: SyncOp, o: OpOutcome, duplicate: boolean): OpResult => ({
  op_id: op.op_id,
  status: o.status,
  duplicate,
  ...(o.result !== undefined ? { result: o.result } : {}),
  ...(o.error ? { error: o.error } : {}),
  ...(o.code ? { code: o.code } : {}),
});

/**
 * Applies a till's operations strictly in its own order. Stops at the first one that cannot be
 * decided now (crash, or another request holds it) and marks it and the rest `retry`.
 */
export async function runOps(ops: SyncOp[], deps: RunDeps): Promise<OpResult[]> {
  const sorted = [...ops].sort((a, b) => a.seq - b.seq);
  const results: OpResult[] = [];
  const retryFrom = (i: number) => {
    for (const rest of sorted.slice(i)) results.push({ op_id: rest.op_id, status: "retry", duplicate: false });
  };

  for (let i = 0; i < sorted.length; i++) {
    const op = sorted[i];
    const occurredAt = correctOccurredAt(op.occurred_at, deps.deviceNow, deps.serverNow);
    const claim = await deps.claim(op, occurredAt);
    if (claim.state === "done") {
      results.push(toResult(op, claim.outcome, true));
      continue;
    }
    if (claim.state === "busy") {
      retryFrom(i);
      break;
    }
    const handler = deps.handlers[op.kind];
    let outcome: OpOutcome;
    if (!handler) {
      outcome = { status: "rejected", code: "unknown_kind", error: `This server does not know "${op.kind}".` };
    } else {
      try {
        outcome = await handler({ ...deps.ctx, opId: op.op_id, occurredAt }, op.payload);
      } catch (e) {
        console.error("[pos sync] handler failed", op.kind, op.op_id, e instanceof Error ? e.message : e);
        await deps.release(op);
        retryFrom(i);
        break;
      }
    }
    await deps.finish(op, outcome);
    results.push(toResult(op, outcome, false));
  }
  return results;
}
```

- [ ] **Step 4: Run, expect pass**

Run: `npx tsx --test src/lib/pos-sync.test.ts`
Expected: 9 tests pass.

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(pos-sync): pure sync rules (ordering, idempotency, clock, limits)"
```

---

## Task 5: Store, handlers and pull registry (SERVER)

**Files:**
- Create: `src/lib/pos-sync-store.ts`, `src/lib/pos-sync-handlers.ts`, `src/lib/pos-sync-pull.ts`

- [ ] **Step 1: DB side** — `src/lib/pos-sync-store.ts`

```ts
// Blink POS offline sync — database side of runOps (pos_sync_ops) and till registration (pos_devices).
import { PROCESSING_STALE_MS, type ClaimResult, type OpOutcome, type SyncOp } from "./pos-sync";
import { supabaseAdmin } from "./supabase";

export interface PosDevice {
  id: string;
  code: number;
  name: string;
  retired: boolean;
}

/** Known till -> itself; new till -> registered with the store's next code. Null on failure. */
export async function registerDevice(storeId: string, deviceId: string, userAgent: string | null, appVersion: string | null): Promise<PosDevice | null> {
  const { data, error } = await supabaseAdmin.rpc("pos_device_register", {
    p_store_id: storeId,
    p_device_id: deviceId,
    p_user_agent: userAgent,
    p_app_version: appVersion,
  });
  if (error || !data) {
    console.error("[pos sync] register device", error?.message);
    return null;
  }
  return data as PosDevice;
}

export function opStore(storeId: string, deviceId: string, actor: { staff_id: string | null; actor_user_id: string }) {
  return {
    async claim(op: SyncOp, occurredAt: string): Promise<ClaimResult> {
      const ins = await supabaseAdmin.from("pos_sync_ops").insert({
        op_id: op.op_id,
        store_id: storeId,
        device_id: deviceId,
        seq: op.seq,
        kind: op.kind,
        occurred_at: occurredAt,
        status: "processing",
        ...actor,
      });
      if (!ins.error) return { state: "new" };
      if (ins.error.code !== "23505") throw new Error(ins.error.message);

      const { data, error } = await supabaseAdmin
        .from("pos_sync_ops")
        .select("store_id, status, result, received_at")
        .eq("op_id", op.op_id)
        .maybeSingle();
      if (error || !data) throw new Error(error?.message ?? "op lookup failed");
      if (data.store_id !== storeId) {
        return { state: "done", outcome: { status: "rejected", code: "op_id_conflict", error: "This record id is already used." } };
      }
      if (data.status !== "processing") {
        return { state: "done", outcome: { ...((data.result as OpOutcome | null) ?? {}), status: data.status } as OpOutcome };
      }
      if (Date.now() - Date.parse(data.received_at) < PROCESSING_STALE_MS) return { state: "busy" };
      // Abandoned by a crashed request: take it over (only one taker wins the update).
      const take = await supabaseAdmin
        .from("pos_sync_ops")
        .update({ received_at: new Date().toISOString() })
        .eq("op_id", op.op_id)
        .eq("status", "processing")
        .eq("received_at", data.received_at)
        .select("op_id");
      return take.data?.length ? { state: "new" } : { state: "busy" };
    },

    async finish(op: SyncOp, outcome: OpOutcome): Promise<void> {
      const { issues, ...stored } = outcome;
      const { error } = await supabaseAdmin.from("pos_sync_ops").update({ status: outcome.status, result: stored }).eq("op_id", op.op_id);
      if (error) throw new Error(error.message);
      if (issues?.length) {
        const ins = await supabaseAdmin
          .from("pos_sync_issues")
          .insert(issues.map((i) => ({ store_id: storeId, device_id: deviceId, op_id: op.op_id, kind: i.kind, severity: i.severity, details: i.details })));
        if (ins.error) console.error("[pos sync] issues", ins.error.message);
      }
    },

    async release(op: SyncOp): Promise<void> {
      await supabaseAdmin.from("pos_sync_ops").delete().eq("op_id", op.op_id).eq("status", "processing");
    },
  };
}
```

- [ ] **Step 2: Handlers** — `src/lib/pos-sync-handlers.ts`

```ts
// Blink POS offline sync — one handler per operation kind. Stage 0 has only the health check;
// stage 1 adds "sale.create" etc. here, each calling the same code as its online endpoint.
import type { OpHandler } from "./pos-sync";

export const SYNC_HANDLERS: Record<string, OpHandler> = {
  /** "Send test record" in the sync centre: proves queue -> push -> record -> result. */
  "sync.ping": async (ctx) => ({ status: "applied", result: { received_at: new Date().toISOString(), occurred_at: ctx.occurredAt } }),
};
```

- [ ] **Step 3: Pull registry** — `src/lib/pos-sync-pull.ts`

First open `src/routes/pos/settings/index.ts` and copy the exact `stores` column list its `GET /` selects (name, logo, phone, `pos_settings`); use those names in `settings.load` below if they differ.

```ts
// Blink POS offline sync — what a till copies locally. One entry per local table.
// `since` null = first pull (everything). Cost fields must be dropped for cashiers by the entry itself.
import { supabaseAdmin } from "./supabase";
import type { PosStaffRole } from "./pos-auth";

export interface PullCtx {
  storeId: string;
  since: string | null;
  staffRole: PosStaffRole | null;
}
export interface PullTable {
  /** Local table name on the till. */
  name: string;
  /** Server table whose deletes are tracked in pos_tombstones (omit for single-row tables). */
  tombstones?: string;
  load(ctx: PullCtx): Promise<Record<string, unknown>[]>;
}

export const PULL_TABLES: PullTable[] = [
  {
    name: "staff",
    tombstones: "pos_staff",
    async load({ storeId, since }) {
      let q = supabaseAdmin.from("pos_staff").select("id, name, role, is_active, updated_at").eq("store_id", storeId);
      if (since) q = q.gte("updated_at", since);
      const { data, error } = await q.order("updated_at").limit(1000);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  },
  {
    name: "settings",
    // One row per store, always sent: it is tiny and stores.updated_at moves for unrelated reasons.
    async load({ storeId }) {
      const { data, error } = await supabaseAdmin.from("stores").select("id, name, logo, phone, pos_settings").eq("id", storeId).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? [data] : [];
    },
  },
];

export async function pullChanges(ctx: PullCtx): Promise<Record<string, { rows: Record<string, unknown>[]; deleted: string[] }>> {
  const tracked = PULL_TABLES.filter((t) => t.tombstones).map((t) => t.tombstones as string);
  const [rows, tombs] = await Promise.all([
    Promise.all(PULL_TABLES.map((t) => t.load(ctx))),
    ctx.since && tracked.length
      ? supabaseAdmin
          .from("pos_tombstones")
          .select("table_name, row_id")
          .eq("store_id", ctx.storeId)
          .in("table_name", tracked)
          .gte("deleted_at", ctx.since)
          .limit(5000)
      : Promise.resolve({ data: [] as { table_name: string; row_id: string }[], error: null }),
  ]);
  if (tombs.error) throw new Error(tombs.error.message);
  const out: Record<string, { rows: Record<string, unknown>[]; deleted: string[] }> = {};
  PULL_TABLES.forEach((t, i) => {
    out[t.name] = {
      rows: rows[i],
      deleted: (tombs.data ?? []).filter((d) => d.table_name === t.tombstones).map((d) => d.row_id),
    };
  });
  return out;
}
```

- [ ] **Step 4: Typecheck and commit**

```bash
npm run typecheck
git add -A && git commit -m "feat(pos-sync): op store, ping handler, pull registry"
```

---

## Task 6: Sync routes (SERVER)

**Files:**
- Create: `src/validators/pos-sync.ts`, `src/routes/pos/sync/index.ts`
- Modify: `src/routes/pos/index.ts`, `src/config/env.ts`, `.env.example`, `src/routes/pos/README.md`

- [ ] **Step 1: Validators** — `src/validators/pos-sync.ts`

```ts
// Blink POS offline sync — request/response schemas (routes/pos/sync, rules in lib/pos-sync.ts).
import { z } from "../openapi";
import { SYNC_MAX_OPS } from "../lib/pos-sync";

const iso = z.string().min(10).max(40).openapi({ example: "2026-12-06T10:00:00.000Z" });
const deviceId = z.string().uuid().openapi({ description: "Generated once on the till and kept in its local database" });

export const PosSyncDevice = z
  .object({ id: z.string().uuid(), code: z.number().int(), name: z.string(), retired: z.boolean() })
  .openapi("PosSyncDevice");

export const PosSyncLimits = z
  .object({ warn_h: z.number(), block_h: z.number() })
  .openapi("PosSyncLimits", { description: "Hours a till may stay offline before the warning / before new records are blocked" });

export const posSyncHeartbeatBody = z
  .object({
    device_id: deviceId,
    pending: z.number().int().min(0).max(1_000_000),
    oldest_pending_at: iso.nullable().optional(),
    app_version: z.string().max(60).optional(),
    closing: z.boolean().optional().openapi({ description: "true from the beacon sent when the POS window closes" }),
  })
  .openapi("PosSyncHeartbeatBody");

export const PosSyncHeartbeatResponse = z
  .object({ server_now: iso, limits: PosSyncLimits, device: PosSyncDevice })
  .openapi("PosSyncHeartbeatResponse");

const op = z.object({
  op_id: z.string().uuid(),
  seq: z.number().int().positive(),
  kind: z.string().min(1).max(60).regex(/^[a-z][a-z0-9_.]*$/),
  occurred_at: iso,
  payload: z.unknown().optional(),
});

export const posSyncPushBody = z
  .object({
    device_id: deviceId,
    device_now: iso.openapi({ description: "The till's clock when it sent this; used to correct occurred_at" }),
    ops: z.array(op).min(1).max(SYNC_MAX_OPS),
  })
  .openapi("PosSyncPushBody");

export const PosSyncOpResult = z
  .object({
    op_id: z.string().uuid(),
    status: z.enum(["applied", "review", "rejected", "retry"]).openapi({
      description: "applied/review = recorded; rejected = refused for good; retry = nothing recorded, send again",
    }),
    duplicate: z.boolean().openapi({ description: "The server already had this op_id; the stored answer is returned" }),
    result: z.unknown().optional(),
    error: z.string().optional(),
    code: z.string().optional(),
  })
  .openapi("PosSyncOpResult");

export const PosSyncPushResponse = z.object({ server_now: iso, results: z.array(PosSyncOpResult) }).openapi("PosSyncPushResponse");

export const posSyncPullQuery = z.object({ cursor: iso.optional() });

export const PosSyncPullResponse = z
  .object({
    server_now: iso,
    cursor: iso.openapi({ description: "Send back as ?cursor= on the next pull" }),
    tables: z.record(z.object({ rows: z.array(z.record(z.unknown())), deleted: z.array(z.string().uuid()) })),
  })
  .openapi("PosSyncPullResponse");

export const PosSyncDeviceRow = z
  .object({
    id: z.string().uuid(),
    code: z.number().int(),
    name: z.string(),
    last_seen_at: z.string().nullable(),
    last_sync_at: z.string().nullable(),
    pending_count: z.number().int(),
    oldest_pending_at: z.string().nullable(),
    retired_at: z.string().nullable(),
  })
  .openapi("PosSyncDeviceRow");

export const PosSyncDevicesResponse = z.object({ devices: z.array(PosSyncDeviceRow) }).openapi("PosSyncDevicesResponse");

export const posSyncDeviceBody = z
  .object({ name: z.string().trim().min(1).max(40).optional(), retired: z.boolean().optional() })
  .refine((b) => b.name !== undefined || b.retired !== undefined, "Nothing to change")
  .openapi("PosSyncDeviceBody");
```

- [ ] **Step 2: Routes** — `src/routes/pos/sync/index.ts`

```ts
// POS offline sync — mounted at /pos/sync (routes/pos/index.ts). Any till role.
// push: a till's queued operations, applied once each, in its order (lib/pos-sync.ts).
// pull: rows changed since the cursor + deleted ids. heartbeat: "this till is alive".
// devices: the owner/manager names or retires tills.
import { env } from "../../../config/env";
import { offlineLimits, pullCursor, runOps } from "../../../lib/pos-sync";
import { SYNC_HANDLERS } from "../../../lib/pos-sync-handlers";
import { pullChanges } from "../../../lib/pos-sync-pull";
import { opStore, registerDevice } from "../../../lib/pos-sync-store";
import { supabaseAdmin } from "../../../lib/supabase";
import { getPos, requirePosRole } from "../../../middleware/pos-auth";
import { bearer, createRoute, errorResponses, IdParam, json, router } from "../../../openapi";
import {
  PosSyncDeviceRow,
  PosSyncDevicesResponse,
  PosSyncHeartbeatResponse,
  PosSyncPullResponse,
  PosSyncPushResponse,
  posSyncDeviceBody,
  posSyncHeartbeatBody,
  posSyncPullQuery,
  posSyncPushBody,
} from "../../../validators/pos-sync";

const app = router();

const DEVICE_COLS = "id, code, name, last_seen_at, last_sync_at, pending_count, oldest_pending_at, retired_at";
const RETIRED = { error: "This till was retired by the store owner.", code: "device_retired" } as const;
const FAILED = { error: "This till could not be registered. Please try again.", code: "device_failed" } as const;

// ─── POST /pos/sync/heartbeat ────────────────────────────────────────
app.openapi(
  createRoute({
    method: "post",
    path: "/heartbeat",
    operationId: "posSyncHeartbeat",
    tags: ["pos"],
    security: bearer,
    request: { body: { ...json(posSyncHeartbeatBody), required: true } },
    responses: { 200: json(PosSyncHeartbeatResponse), 400: errorResponses[400], 401: errorResponses[401], 403: errorResponses[403] },
  }),
  async (c) => {
    const { storeId } = getPos(c);
    const body = c.req.valid("json");
    const device = await registerDevice(storeId, body.device_id, c.req.header("user-agent") ?? null, body.app_version ?? null);
    if (!device) return c.json(FAILED, 400);
    if (device.retired) return c.json(RETIRED, 403);
    const now = new Date().toISOString();
    await supabaseAdmin
      .from("pos_devices")
      .update({
        last_seen_at: now,
        pending_count: body.pending,
        oldest_pending_at: body.oldest_pending_at ?? null,
        closed_cleanly: body.closing === true && body.pending === 0,
        ...(body.app_version ? { app_version: body.app_version } : {}),
      })
      .eq("id", device.id);
    return c.json({ server_now: now, limits: offlineLimits(env), device }, 200);
  }
);

// ─── POST /pos/sync/push ─────────────────────────────────────────────
app.openapi(
  createRoute({
    method: "post",
    path: "/push",
    operationId: "posSyncPush",
    tags: ["pos"],
    security: bearer,
    request: { body: { ...json(posSyncPushBody), required: true } },
    responses: { 200: json(PosSyncPushResponse), 400: errorResponses[400], 401: errorResponses[401], 403: errorResponses[403] },
  }),
  async (c) => {
    const { storeId, staff } = getPos(c);
    const body = c.req.valid("json");
    const device = await registerDevice(storeId, body.device_id, c.req.header("user-agent") ?? null, null);
    if (!device) return c.json(FAILED, 400);
    if (device.retired) return c.json(RETIRED, 403);

    const serverNow = new Date();
    const actor = { staff_id: staff?.id ?? null, actor_user_id: c.get("userId") };
    const results = await runOps(body.ops, {
      handlers: SYNC_HANDLERS,
      ctx: { storeId, deviceId: device.id, staffId: actor.staff_id, actorUserId: actor.actor_user_id },
      serverNow,
      deviceNow: body.device_now,
      ...opStore(storeId, device.id, actor),
    });
    const now = serverNow.toISOString();
    await supabaseAdmin.from("pos_devices").update({ last_seen_at: now, last_sync_at: now, closed_cleanly: false }).eq("id", device.id);
    return c.json({ server_now: now, results }, 200);
  }
);

// ─── GET /pos/sync/pull ──────────────────────────────────────────────
app.openapi(
  createRoute({
    method: "get",
    path: "/pull",
    operationId: "posSyncPull",
    tags: ["pos"],
    security: bearer,
    request: { query: posSyncPullQuery },
    responses: { 200: json(PosSyncPullResponse), 400: errorResponses[400], 401: errorResponses[401] },
  }),
  async (c) => {
    const { storeId, staff } = getPos(c);
    const { cursor } = c.req.valid("query");
    const started = new Date();
    try {
      const tables = await pullChanges({ storeId, since: cursor ?? null, staffRole: staff?.role ?? null });
      return c.json({ server_now: started.toISOString(), cursor: pullCursor(started), tables }, 200);
    } catch (e) {
      console.error("[pos sync pull]", e instanceof Error ? e.message : e);
      return c.json({ error: "The store data could not be loaded. Please try again.", code: "pull_failed" }, 400);
    }
  }
);

// ─── GET /pos/sync/devices ───────────────────────────────────────────
app.openapi(
  createRoute({
    method: "get",
    path: "/devices",
    operationId: "posSyncDevices",
    tags: ["pos"],
    security: bearer,
    middleware: [requirePosRole("manager")] as const,
    responses: { 200: json(PosSyncDevicesResponse), 401: errorResponses[401], 403: errorResponses[403] },
  }),
  async (c) => {
    const { storeId } = getPos(c);
    const { data } = await supabaseAdmin.from("pos_devices").select(DEVICE_COLS).eq("store_id", storeId).order("code");
    return c.json({ devices: (data ?? []) as any[] }, 200);
  }
);

// ─── PATCH /pos/sync/devices/{id} ────────────────────────────────────
app.openapi(
  createRoute({
    method: "patch",
    path: "/devices/{id}",
    operationId: "posSyncDeviceUpdate",
    tags: ["pos"],
    security: bearer,
    middleware: [requirePosRole("manager")] as const,
    request: { params: IdParam, body: { ...json(posSyncDeviceBody), required: true } },
    responses: { 200: json(PosSyncDeviceRow), 401: errorResponses[401], 403: errorResponses[403], 404: errorResponses[404] },
  }),
  async (c) => {
    const { storeId } = getPos(c);
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const patch: Record<string, unknown> = {};
    if (body.name !== undefined) patch.name = body.name;
    if (body.retired !== undefined) patch.retired_at = body.retired ? new Date().toISOString() : null;
    const { data } = await supabaseAdmin.from("pos_devices").update(patch).eq("id", id).eq("store_id", storeId).select(DEVICE_COLS).maybeSingle();
    if (!data) return c.json({ error: "Till not found" }, 404);
    return c.json(data as any, 200);
  }
);

export default app;
```
- [ ] **Step 3: Mount** — `src/routes/pos/index.ts`: add `import sync from "./sync";` with the other imports and `app.route("/sync", sync);` after `app.route("/zakat", zakat);`.

- [ ] **Step 4: Env** — `src/config/env.ts`, after `POS_INVOICE_SCAN_MODEL`:

```ts
  // POS offline mode (src/lib/pos-sync.ts): hours a till may stay offline before the warning /
  // before new records are blocked. Sent to tills in the heartbeat, so a change needs no POS release.
  POS_OFFLINE_WARN_H: z.preprocess(blankToUndefined, z.string().trim().optional()),
  POS_OFFLINE_BLOCK_H: z.preprocess(blankToUndefined, z.string().trim().optional()),
```

`.env.example`, next to the other `POS_` lines:
```
# Hours a POS till may stay offline: warning / block (defaults 12 / 72)
POS_OFFLINE_WARN_H=
POS_OFFLINE_BLOCK_H=
```

- [ ] **Step 5: README** — in `src/routes/pos/README.md`, add `sync` to the mounted-folders list in "Layout" and append:

```md
## Offline sync (`/pos/sync`, stage 0)
`POST /heartbeat`, `POST /push`, `GET /pull`, `GET /devices`, `PATCH /devices/{id}`. Design:
`safwanPos/docs/superpowers/specs/2026-12-05-pos-offline-sync-design.md`.
- A till queues **operations** `{ op_id, seq, kind, occurred_at, payload }` and pushes them in order. `op_id` is the
  idempotency key (`pos_sync_ops`): a repeat returns the stored answer with `duplicate: true`.
- To make something work offline, add a handler to `src/lib/pos-sync-handlers.ts` that calls the same code as the online
  endpoint. Return an outcome for anything decided (`rejected` is final); **throw** only for failures worth retrying.
  A handler can run twice for one `op_id` after a crash: key its rows on a client id.
- To copy a table to the tills, add an entry to `PULL_TABLES` (`src/lib/pos-sync-pull.ts`) and a `pos_tombstone`
  delete trigger on the table. Drop cost fields for cashiers inside the entry.
- These three endpoints also answer while the till is locked (`allowedWhileLocked`).
```

- [ ] **Step 6: Typecheck, openapi, commit**

```bash
npm run typecheck && npm test && npm run openapi
git add -A && git commit -m "feat(pos-sync): heartbeat, push, pull and device routes"
```
Expected: typecheck and tests pass; `openapi.json` gains the five `posSync*` operations (tag `pos`, which the mobile app's orval config already excludes).

---

## Task 7: A locked till keeps syncing (SERVER, test first)

**Files:**
- Modify: `src/lib/pos-auth.ts:302`, `src/lib/pos-auth.test.ts`

- [ ] **Step 1: Add the failing test** — in `src/lib/pos-auth.test.ts`, directly after the existing top-level test `"a locked till only reaches the lock-screen endpoints"`, add:

```ts
it("a locked till keeps syncing, but cannot manage tills", async () => {
  const { allowedWhileLocked } = await import("./pos-auth");
  for (const p of ["/pos/sync/push", "/pos/sync/pull", "/pos/sync/heartbeat", "/blink/pos/sync/push"]) {
    assert.equal(allowedWhileLocked(p, p.startsWith("/blink") ? "/blink" : ""), true, p);
  }
  for (const p of ["/pos/sync/devices", "/pos/sync/devices/x", "/pos/sync", "/pos/sync/push/x"]) {
    assert.equal(allowedWhileLocked(p), false, p);
  }
});
```

- [ ] **Step 2: Run, expect failure**

Run: `npx tsx --test src/lib/pos-auth.test.ts`
Expected: FAIL on the new test (`false !== true`).

- [ ] **Step 3: Implement** — `src/lib/pos-auth.ts`

```ts
/** What a locked till may still call: list staff, unlock, owner PIN back, profile, sign out, and background sync. */
const LOCKED_ALLOWED = /^\/pos\/(staff\/(pick|unlock|lock)|me|auth\/logout|sync\/(push|pull|heartbeat))\/?$/;
```

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx tsx --test src/lib/pos-auth.test.ts
git add -A && git commit -m "feat(pos-sync): a locked till keeps syncing"
```

**Hand-off to the user after Task 7:** the migration `20261206120000_pos_offline_sync.sql` must be applied to the cloud database and the server deployed (by the user) before Task 16. Tasks 8–15 do not need it.

---

## Task 8: Local database (POS, test first)

**Files:**
- Create: `src/lib/offline/types.ts`, `src/lib/offline/db.ts`, `src/lib/offline/__tests__/db.test.ts`

- [ ] **Step 1: Install**

```bash
cd ~/safwanPos-wt/pos-offline
npm i dexie@^4 dexie-react-hooks@^1 && npm i -D fake-indexeddb@^6
```

- [ ] **Step 2: Types** — `src/lib/offline/types.ts`

```ts
/** Offline sync — shapes shared by the local DB, the engine and the `/sync-api` bridge (snake_case = wire). */

export type OpStatus = "pending" | "applied" | "review" | "rejected";

/** One queued operation. `seq` is this till's own order; the server applies in that order. */
export interface OutboxOp {
  opId: string;
  seq: number;
  kind: string;
  payload: unknown;
  /** ISO, the till's clock when it happened. */
  occurredAt: string;
  status: OpStatus;
  /** Times the server answered "retry" for it. */
  attempts: number;
  error: string | null;
  code: string | null;
  result: unknown;
  syncedAt: string | null;
}

export interface SyncDevice {
  id: string;
  code: number;
  name: string;
  retired: boolean;
}
export interface SyncLimits {
  warn_h: number;
  block_h: number;
}

export interface BeatBody {
  device_id: string;
  pending: number;
  oldest_pending_at: string | null;
  app_version?: string;
  closing?: boolean;
}
export interface BeatResponse {
  server_now: string;
  limits: SyncLimits;
  device: SyncDevice;
}

export interface WireOp {
  op_id: string;
  seq: number;
  kind: string;
  occurred_at: string;
  payload: unknown;
}
export interface PushBody {
  device_id: string;
  device_now: string;
  ops: WireOp[];
}
export interface WireResult {
  op_id: string;
  status: "applied" | "review" | "rejected" | "retry";
  duplicate: boolean;
  result?: unknown;
  error?: string;
  code?: string;
}
export interface PushResponse {
  server_now: string;
  results: WireResult[];
}

export interface PullResponse {
  server_now: string;
  cursor: string;
  tables: Record<string, { rows: Record<string, unknown>[]; deleted: string[] }>;
}

export interface LocalStaff {
  id: string;
  name: string;
  role: "manager" | "cashier" | "repair";
  is_active: boolean;
  updated_at: string;
}
export interface LocalSettings {
  id: string;
  name: string;
  logo: string | null;
  phone: string | null;
  pos_settings: Record<string, string>;
}
```

- [ ] **Step 3: Write the failing test** — `src/lib/offline/__tests__/db.test.ts`

```ts
import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { PosLocalDb, getDeviceId, getMeta, setMeta } from "@/lib/offline/db";

describe("local db", () => {
  it("keeps one database per store", async () => {
    const a = new PosLocalDb("store-a");
    const b = new PosLocalDb("store-b");
    await setMeta(a, "cursor", "2026-12-06T10:00:00.000Z");
    expect(await getMeta<string>(a, "cursor")).toBe("2026-12-06T10:00:00.000Z");
    expect(await getMeta<string>(b, "cursor")).toBeUndefined();
    a.close();
    b.close();
  });

  it("creates the device id once and keeps it", async () => {
    const db = new PosLocalDb("store-c");
    const first = await getDeviceId(db);
    expect(first).toMatch(/^[0-9a-f-]{36}$/);
    expect(await getDeviceId(db)).toBe(first);
    db.close();
    const reopened = new PosLocalDb("store-c");
    expect(await getDeviceId(reopened)).toBe(first);
    reopened.close();
  });
});
```

- [ ] **Step 4: Run, expect failure**

Run: `npx vitest run src/lib/offline`
Expected: FAIL, cannot resolve `@/lib/offline/db`.

- [ ] **Step 5: Implement** — `src/lib/offline/db.ts`

```ts
import Dexie, { type Table } from "dexie";

import type { LocalSettings, LocalStaff, OutboxOp } from "@/lib/offline/types";

interface MetaRow {
  key: string;
  value: unknown;
}

/**
 * The till's local copy of ONE store (IndexedDB). A different store = a different database,
 * so switching store can never mix two shops' queues.
 *
 * Changing the schema: add `this.version(n + 1).stores({...})` below; never edit an old version.
 */
export class PosLocalDb extends Dexie {
  outbox!: Table<OutboxOp, string>;
  meta!: Table<MetaRow, string>;
  staff!: Table<LocalStaff, string>;
  settings!: Table<LocalSettings, string>;

  constructor(readonly storeId: string) {
    super(`blink-pos:${storeId}`);
    this.version(1).stores({
      outbox: "opId, seq, status, [status+seq]",
      meta: "key",
      staff: "id",
      settings: "id",
    });
  }
}

/** Meta keys: deviceId, seq, cursor, lastContactAt, lastSyncAt, limits, device. */
export async function getMeta<T>(db: PosLocalDb, key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}

export async function setMeta(db: PosLocalDb, key: string, value: unknown): Promise<void> {
  await db.meta.put({ key, value });
}

/** This till's id for this store: created on first use, then kept for the life of the local database. */
export async function getDeviceId(db: PosLocalDb): Promise<string> {
  return db.transaction("rw", db.meta, async () => {
    const existing = await getMeta<string>(db, "deviceId");
    if (existing) return existing;
    const id = crypto.randomUUID();
    await setMeta(db, "deviceId", id);
    return id;
  });
}
```

- [ ] **Step 6: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline
git add -A && git commit -m "feat(offline): local database per store"
```

---

## Task 9: Outbox (POS, test first)

**Files:**
- Create: `src/lib/offline/outbox.ts`, `src/lib/offline/__tests__/outbox.test.ts`

- [ ] **Step 1: Write the failing tests** — `src/lib/offline/__tests__/outbox.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb } from "@/lib/offline/db";
import { applyResults, enqueue, oldestPendingAt, pendingCount, pendingOps } from "@/lib/offline/outbox";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`outbox-${++n}`);
});
const at = (iso: string) => () => new Date(iso);

describe("outbox", () => {
  it("numbers operations in the order they were made", async () => {
    const a = await enqueue(db, { kind: "sync.ping", payload: 1 });
    const b = await enqueue(db, { kind: "sync.ping", payload: 2 });
    expect([a.seq, b.seq]).toEqual([1, 2]);
    expect(a.opId).not.toBe(b.opId);
    expect((await pendingOps(db)).map((o) => o.payload)).toEqual([1, 2]);
    expect(await pendingCount(db)).toBe(2);
  });

  it("saves the operation and its effect on the local copy together", async () => {
    await enqueue(db, {
      kind: "sync.ping",
      payload: null,
      apply: async () => {
        await db.staff.put({ id: "s1", name: "Amine", role: "cashier", is_active: true, updated_at: "x" });
      },
    });
    expect(await db.staff.count()).toBe(1);

    await expect(
      enqueue(db, {
        kind: "sync.ping",
        payload: null,
        apply: async () => {
          await db.staff.put({ id: "s2", name: "Bad", role: "cashier", is_active: true, updated_at: "x" });
          throw new Error("local rule failed");
        },
      })
    ).rejects.toThrow("local rule failed");
    expect(await db.staff.count()).toBe(1);
    expect(await pendingCount(db)).toBe(1);
  });

  it("gives the oldest waiting time", async () => {
    expect(await oldestPendingAt(db)).toBeNull();
    await enqueue(db, { kind: "sync.ping", payload: 1 }, at("2026-12-06T08:00:00.000Z"));
    await enqueue(db, { kind: "sync.ping", payload: 2 }, at("2026-12-06T09:00:00.000Z"));
    expect(await oldestPendingAt(db)).toBe("2026-12-06T08:00:00.000Z");
  });

  it("records what the server answered", async () => {
    const a = await enqueue(db, { kind: "sync.ping", payload: 1 });
    const b = await enqueue(db, { kind: "sync.ping", payload: 2 });
    const c = await enqueue(db, { kind: "sync.ping", payload: 3 });
    const done = await applyResults(
      db,
      [
        { op_id: a.opId, status: "applied", duplicate: false, result: { ok: true } },
        { op_id: b.opId, status: "rejected", duplicate: false, error: "No.", code: "unknown_kind" },
        { op_id: c.opId, status: "retry", duplicate: false },
      ],
      at("2026-12-06T10:00:00.000Z")
    );
    expect(done).toBe(2);
    expect((await db.outbox.get(a.opId))?.status).toBe("applied");
    expect((await db.outbox.get(a.opId))?.syncedAt).toBe("2026-12-06T10:00:00.000Z");
    expect(await db.outbox.get(b.opId)).toMatchObject({ status: "rejected", error: "No.", code: "unknown_kind" });
    expect(await db.outbox.get(c.opId)).toMatchObject({ status: "pending", attempts: 1 });
    expect((await pendingOps(db)).map((o) => o.opId)).toEqual([c.opId]);
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `npx vitest run src/lib/offline/__tests__/outbox.test.ts`
Expected: FAIL, cannot resolve `@/lib/offline/outbox`.

- [ ] **Step 3: Implement** — `src/lib/offline/outbox.ts`

```ts
import Dexie from "dexie";

import { getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import type { OutboxOp, WireResult } from "@/lib/offline/types";

export interface EnqueueInput {
  kind: string;
  payload: unknown;
  /**
   * Shows the change on this till at once (writes to the local tables). Runs in the SAME
   * transaction as the queue insert: either both are saved or neither.
   * Only touch `db` tables inside; do not await anything else (fetch, timers) or IndexedDB ends the transaction.
   */
  apply?: () => Promise<void>;
}

/** Queue a change. Returns as soon as it is safely stored; the sync engine sends it. */
export async function enqueue(db: PosLocalDb, input: EnqueueInput, now: () => Date = () => new Date()): Promise<OutboxOp> {
  return db.transaction("rw", db.tables, async () => {
    const seq = ((await getMeta<number>(db, "seq")) ?? 0) + 1;
    await setMeta(db, "seq", seq);
    const op: OutboxOp = {
      opId: crypto.randomUUID(),
      seq,
      kind: input.kind,
      payload: input.payload,
      occurredAt: now().toISOString(),
      status: "pending",
      attempts: 0,
      error: null,
      code: null,
      result: null,
      syncedAt: null,
    };
    await db.outbox.add(op);
    if (input.apply) await input.apply();
    return op;
  });
}

/** Waiting operations, oldest first. */
export function pendingOps(db: PosLocalDb, limit = 50): Promise<OutboxOp[]> {
  return db.outbox.where("[status+seq]").between(["pending", Dexie.minKey], ["pending", Dexie.maxKey]).limit(limit).toArray();
}

export function pendingCount(db: PosLocalDb): Promise<number> {
  return db.outbox.where("status").equals("pending").count();
}

export async function oldestPendingAt(db: PosLocalDb): Promise<string | null> {
  return (await pendingOps(db, 1))[0]?.occurredAt ?? null;
}

/** Store the server's answers. Returns how many operations are now settled (not `retry`). */
export async function applyResults(db: PosLocalDb, results: WireResult[], now: () => Date = () => new Date()): Promise<number> {
  return db.transaction("rw", db.outbox, async () => {
    let settled = 0;
    for (const r of results) {
      const op = await db.outbox.get(r.op_id);
      if (!op || op.status !== "pending") continue;
      if (r.status === "retry") {
        await db.outbox.update(r.op_id, { attempts: op.attempts + 1 });
        continue;
      }
      await db.outbox.update(r.op_id, {
        status: r.status,
        result: r.result ?? null,
        error: r.error ?? null,
        code: r.code ?? null,
        syncedAt: now().toISOString(),
      });
      settled++;
    }
    return settled;
  });
}

/** Keep the queue small: drop applied operations beyond the newest `keep`. Review/rejected ones stay. */
export async function pruneApplied(db: PosLocalDb, keep = 500): Promise<void> {
  const applied = await db.outbox.where("status").equals("applied").sortBy("seq");
  const extra = applied.slice(0, Math.max(0, applied.length - keep)).map((o) => o.opId);
  if (extra.length) await db.outbox.bulkDelete(extra);
}
```

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline
git add -A && git commit -m "feat(offline): operation queue (outbox)"
```

---

## Task 10: Transport (POS, test first)

**Files:**
- Create: `src/lib/offline/transport.ts`, `src/lib/offline/__tests__/transport.test.ts`

- [ ] **Step 1: Write the failing tests** — `src/lib/offline/__tests__/transport.test.ts`

```ts
import { describe, expect, it } from "vitest";

import { TransportError, httpTransport } from "@/lib/offline/transport";

const reply = (status: number, body: unknown, type = "application/json") =>
  (async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": type } })) as typeof fetch;

const kindOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof TransportError ? e.kind : "other";
  }
};

describe("transport", () => {
  it("returns the body on success", async () => {
    const t = httpTransport(reply(200, { server_now: "x", cursor: "c", tables: {} }));
    expect(await t.pull(null)).toEqual({ server_now: "x", cursor: "c", tables: {} });
  });
  it("sends the cursor", async () => {
    let seen = "";
    const t = httpTransport((async (url: RequestInfo | URL) => {
      seen = String(url);
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch);
    await t.pull("2026-12-06T10:00:00.000Z");
    expect(seen).toBe("/sync-api/pull?cursor=2026-12-06T10%3A00%3A00.000Z");
  });
  it("calls a failed request 'offline'", async () => {
    const t = httpTransport((async () => {
      throw new TypeError("Failed to fetch");
    }) as typeof fetch);
    expect(await kindOf(t.pull(null))).toBe("offline");
  });
  it("calls a Wi-Fi login page 'offline'", async () => {
    expect(await kindOf(httpTransport(reply(200, "<html>login</html>", "text/html")).pull(null))).toBe("offline");
  });
  it("calls 'our server cannot reach Blink' offline", async () => {
    expect(await kindOf(httpTransport(reply(502, { code: "network" })).pull(null))).toBe("offline");
    expect(await kindOf(httpTransport(reply(503, {})).pull(null))).toBe("offline");
  });
  it("tells sign-in, lock, retired and server problems apart", async () => {
    expect(await kindOf(httpTransport(reply(401, { code: "unauthorized" })).pull(null))).toBe("auth");
    expect(await kindOf(httpTransport(reply(423, { code: "till_locked" })).pull(null))).toBe("locked");
    expect(await kindOf(httpTransport(reply(403, { code: "device_retired" })).pull(null))).toBe("device_retired");
    expect(await kindOf(httpTransport(reply(400, { code: "pull_failed" })).pull(null))).toBe("server");
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `npx vitest run src/lib/offline/__tests__/transport.test.ts`
Expected: FAIL, cannot resolve `@/lib/offline/transport`.

- [ ] **Step 3: Implement** — `src/lib/offline/transport.ts`

```ts
import type { BeatBody, BeatResponse, PullResponse, PushBody, PushResponse } from "@/lib/offline/types";

/**
 * Why a sync call failed.
 *  offline        no internet, or our server could not reach Blink: keep the queue, try later
 *  auth           signed out / session ended: the cashier must sign in again
 *  locked         the server refused because the till is locked (should not happen for sync)
 *  device_retired the owner retired this till
 *  server         anything else: a bug or a bad request; shown as "Sync problem"
 */
export type TransportErrorKind = "offline" | "auth" | "locked" | "device_retired" | "server";

export class TransportError extends Error {
  constructor(
    readonly kind: TransportErrorKind,
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "TransportError";
  }
}

export interface SyncTransport {
  beat(body: BeatBody): Promise<BeatResponse>;
  push(body: PushBody): Promise<PushResponse>;
  pull(cursor: string | null): Promise<PullResponse>;
}

/** Talks to the same-origin `/sync-api/*` bridge (which adds the httpOnly POS token). */
export function httpTransport(fetchImpl: typeof fetch = fetch): SyncTransport {
  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(path, { ...init, cache: "no-store", headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
    } catch (e) {
      throw new TransportError("offline", 0, e instanceof Error ? e.message : "Network error");
    }
    // A captive portal answers 200 with HTML; a real answer is always JSON.
    if (!(res.headers.get("content-type") ?? "").includes("application/json")) {
      throw new TransportError("offline", res.status, "Not a Blink answer");
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    if (res.ok) return body as T;
    const message = body.error ?? `HTTP ${res.status}`;
    if (res.status === 401) throw new TransportError("auth", 401, message);
    if (res.status === 423) throw new TransportError("locked", 423, message);
    if (body.code === "device_retired") throw new TransportError("device_retired", res.status, message);
    if (body.code === "network" || res.status === 502 || res.status === 503 || res.status === 504) {
      throw new TransportError("offline", res.status, message);
    }
    throw new TransportError("server", res.status, message);
  }

  return {
    beat: (body) => call<BeatResponse>("/sync-api/beat", { method: "POST", body: JSON.stringify(body) }),
    push: (body) => call<PushResponse>("/sync-api/push", { method: "POST", body: JSON.stringify(body) }),
    pull: (cursor) => call<PullResponse>(cursor ? `/sync-api/pull?cursor=${encodeURIComponent(cursor)}` : "/sync-api/pull"),
  };
}
```

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline
git add -A && git commit -m "feat(offline): sync transport with error kinds"
```

---

## Task 11: Sync engine (POS, test first)

**Files:**
- Create: `src/lib/offline/engine.ts`, `src/lib/offline/__tests__/engine.test.ts`

- [ ] **Step 1: Write the failing tests** — `src/lib/offline/__tests__/engine.test.ts`

```ts
import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, getMeta } from "@/lib/offline/db";
import { SyncEngine, nextDelay } from "@/lib/offline/engine";
import { enqueue, pendingCount } from "@/lib/offline/outbox";
import { TransportError, type SyncTransport } from "@/lib/offline/transport";
import type { PullResponse, PushBody, WireResult } from "@/lib/offline/types";

let n = 0;
let db: PosLocalDb;
beforeEach(() => {
  db = new PosLocalDb(`engine-${++n}`);
});

const beatOk = { server_now: "2026-12-06T10:00:00.000Z", limits: { warn_h: 12, block_h: 72 }, device: { id: "d", code: 2, name: "Till 2", retired: false } };
const emptyPull: PullResponse = { server_now: "2026-12-06T10:00:00.000Z", cursor: "2026-12-06T09:59:55.000Z", tables: {} };

function transport(over: Partial<SyncTransport> = {}): SyncTransport & { pushed: PushBody[]; cursors: (string | null)[] } {
  const pushed: PushBody[] = [];
  const cursors: (string | null)[] = [];
  return {
    pushed,
    cursors,
    beat: async () => beatOk,
    push: async (body) => {
      pushed.push(body);
      return { server_now: beatOk.server_now, results: body.ops.map((o): WireResult => ({ op_id: o.op_id, status: "applied", duplicate: false })) };
    },
    pull: async (cursor) => {
      cursors.push(cursor);
      return emptyPull;
    },
    ...over,
  };
}

describe("sync engine", () => {
  it("sends everything waiting, in order, then reports synced", async () => {
    for (let i = 1; i <= 3; i++) await enqueue(db, { kind: "sync.ping", payload: i });
    const t = transport();
    const state = await new SyncEngine(db, t).syncOnce();
    expect(t.pushed).toHaveLength(1);
    expect(t.pushed[0].ops.map((o) => o.seq)).toEqual([1, 2, 3]);
    expect(await pendingCount(db)).toBe(0);
    expect(state).toMatchObject({ connectivity: "online", phase: "idle", pending: 0, problem: null, device: { code: 2, name: "Till 2" } });
    expect(state.lastSyncAt).not.toBeNull();
  });

  it("sends a long queue in batches of 50", async () => {
    for (let i = 1; i <= 120; i++) await enqueue(db, { kind: "sync.ping", payload: i });
    const t = transport();
    await new SyncEngine(db, t).syncOnce();
    expect(t.pushed.map((p) => p.ops.length)).toEqual([50, 50, 20]);
  });

  it("keeps the queue when there is no internet", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    const t = transport({
      beat: async () => {
        throw new TransportError("offline", 0, "down");
      },
    });
    const state = await new SyncEngine(db, t).syncOnce();
    expect(state).toMatchObject({ connectivity: "offline", pending: 1, problem: null });
    expect(t.pushed).toHaveLength(0);
  });

  it("stops this round when the server says retry, without losing anything", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    await enqueue(db, { kind: "sync.ping", payload: 2 });
    const t = transport({
      push: async (body) => ({
        server_now: beatOk.server_now,
        results: body.ops.map((o, i): WireResult => ({ op_id: o.op_id, status: i === 0 ? "applied" : "retry", duplicate: false })),
      }),
    });
    const state = await new SyncEngine(db, t).syncOnce();
    expect(state.pending).toBe(1);
    expect(state.connectivity).toBe("online");
  });

  it("shows a sign-in problem as a problem, not as offline", async () => {
    const t = transport({
      beat: async () => {
        throw new TransportError("auth", 401, "signed out");
      },
    });
    expect(await new SyncEngine(db, t).syncOnce()).toMatchObject({ connectivity: "online", problem: "auth" });
  });

  it("copies pulled rows, removes deleted ones and remembers the cursor", async () => {
    await db.staff.put({ id: "old", name: "Gone", role: "cashier", is_active: true, updated_at: "x" });
    const t = transport({
      pull: async (cursor) => {
        t.cursors.push(cursor);
        return {
          ...emptyPull,
          tables: {
            staff: { rows: [{ id: "s1", name: "Amine", role: "cashier", is_active: true, updated_at: "y" }], deleted: ["old"] },
            unknown_future_table: { rows: [{ id: "z" }], deleted: [] },
          },
        };
      },
    });
    const engine = new SyncEngine(db, t);
    await engine.syncOnce();
    expect((await db.staff.toArray()).map((s) => s.id)).toEqual(["s1"]);
    expect(await getMeta<string>(db, "cursor")).toBe(emptyPull.cursor);
    await engine.syncOnce();
    expect(t.cursors).toEqual([null, emptyPull.cursor]);
  });

  it("runs one sync at a time", async () => {
    const t = transport();
    const engine = new SyncEngine(db, t);
    const [a, b] = await Promise.all([engine.syncOnce(), engine.syncOnce()]);
    expect(a).toBe(b);
    expect(t.cursors).toHaveLength(1);
  });

  it("tells listeners about progress", async () => {
    await enqueue(db, { kind: "sync.ping", payload: 1 });
    const engine = new SyncEngine(db, transport());
    const phases: string[] = [];
    engine.subscribe((s) => phases.push(s.phase));
    await engine.syncOnce();
    expect(phases).toContain("pushing");
    expect(phases.at(-1)).toBe("idle");
  });
});

describe("nextDelay", () => {
  const base = { connectivity: "online", pending: 0, problem: null } as const;
  it("checks every 2 minutes when idle and every 30 seconds with a queue", () => {
    expect(nextDelay({ ...base }, 0)).toBe(120_000);
    expect(nextDelay({ ...base, pending: 4 }, 0)).toBe(30_000);
  });
  it("backs off when offline: 2 s, 5 s, 15 s, 1 min, then 5 min", () => {
    const off = { ...base, connectivity: "offline" } as const;
    expect([1, 2, 3, 4, 5, 9].map((f) => nextDelay(off, f))).toEqual([2_000, 5_000, 15_000, 60_000, 300_000, 300_000]);
  });
});
```

- [ ] **Step 2: Run, expect failure**

Run: `npx vitest run src/lib/offline/__tests__/engine.test.ts`
Expected: FAIL, cannot resolve `@/lib/offline/engine`.

- [ ] **Step 3: Implement** — `src/lib/offline/engine.ts`

```ts
import type { Table } from "dexie";

import { getDeviceId, getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import { applyResults, oldestPendingAt, pendingCount, pendingOps, pruneApplied } from "@/lib/offline/outbox";
import { TransportError, type SyncTransport, type TransportErrorKind } from "@/lib/offline/transport";
import type { PullResponse, SyncLimits } from "@/lib/offline/types";

export interface SyncState {
  /** Decided by reaching Blink, never by `navigator.onLine` (true on a Wi-Fi without internet). */
  connectivity: "unknown" | "online" | "offline";
  phase: "idle" | "pushing" | "pulling";
  /** Progress of the current push: `done` of `total`. */
  done: number;
  total: number;
  pending: number;
  lastSyncAt: string | null;
  problem: Exclude<TransportErrorKind, "offline"> | null;
  device: { code: number; name: string } | null;
}

export const INITIAL_SYNC_STATE: SyncState = {
  connectivity: "unknown",
  phase: "idle",
  done: 0,
  total: 0,
  pending: 0,
  lastSyncAt: null,
  problem: null,
  device: null,
};

const PUSH_BATCH = 50;

/** Local tables a pull may write. A table the server sends that is not listed here is ignored (older app, newer server). */
const pullTables = (db: PosLocalDb): Record<string, Table<any, string>> => ({ staff: db.staff, settings: db.settings });

export class SyncEngine {
  private state: SyncState = INITIAL_SYNC_STATE;
  private listeners = new Set<(s: SyncState) => void>();
  private running: Promise<SyncState> | null = null;

  constructor(
    private readonly db: PosLocalDb,
    private readonly transport: SyncTransport,
    private readonly opts: { now?: () => Date; appVersion?: string } = {}
  ) {}

  getState(): SyncState {
    return this.state;
  }

  subscribe(fn: (s: SyncState) => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private set(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn(this.state);
  }

  private now(): Date {
    return this.opts.now?.() ?? new Date();
  }

  /** Re-read the queue size (call after `enqueue` so the pill updates at once). */
  async refreshPending(): Promise<void> {
    this.set({ pending: await pendingCount(this.db) });
  }

  /** One full round: heartbeat, push the queue, pull changes. Never throws; the result is the state. */
  syncOnce(): Promise<SyncState> {
    if (!this.running) {
      this.running = this.round().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async round(): Promise<SyncState> {
    try {
      const deviceId = await getDeviceId(this.db);
      const pending = await pendingCount(this.db);
      this.set({ pending, done: 0, total: pending, lastSyncAt: (await getMeta<string>(this.db, "lastSyncAt")) ?? null });

      const beat = await this.transport.beat({
        device_id: deviceId,
        pending,
        oldest_pending_at: await oldestPendingAt(this.db),
        app_version: this.opts.appVersion,
      });
      await setMeta(this.db, "lastContactAt", this.now().toISOString());
      await setMeta(this.db, "limits", beat.limits satisfies SyncLimits);
      await setMeta(this.db, "device", beat.device);
      this.set({ connectivity: "online", problem: null, device: { code: beat.device.code, name: beat.device.name } });

      let done = 0;
      for (;;) {
        const ops = await pendingOps(this.db, PUSH_BATCH);
        if (!ops.length) break;
        this.set({ phase: "pushing" });
        const res = await this.transport.push({
          device_id: deviceId,
          device_now: this.now().toISOString(),
          ops: ops.map((o) => ({ op_id: o.opId, seq: o.seq, kind: o.kind, occurred_at: o.occurredAt, payload: o.payload })),
        });
        const settled = await applyResults(this.db, res.results, () => this.now());
        done += settled;
        this.set({ done, pending: await pendingCount(this.db) });
        // Anything answered "retry" must wait for the next round, and so must everything after it.
        if (settled < ops.length) break;
      }

      this.set({ phase: "pulling" });
      const cursor = (await getMeta<string>(this.db, "cursor")) ?? null;
      await this.applyPull(await this.transport.pull(cursor));

      const lastSyncAt = this.now().toISOString();
      await setMeta(this.db, "lastSyncAt", lastSyncAt);
      await pruneApplied(this.db);
      this.set({ phase: "idle", lastSyncAt, pending: await pendingCount(this.db) });
    } catch (e) {
      const pending = await pendingCount(this.db).catch(() => this.state.pending);
      if (e instanceof TransportError && e.kind === "offline") {
        this.set({ phase: "idle", connectivity: "offline", pending });
      } else if (e instanceof TransportError) {
        this.set({ phase: "idle", connectivity: "online", problem: e.kind as SyncState["problem"], pending });
      } else {
        console.error("[sync]", e);
        this.set({ phase: "idle", problem: "server", pending });
      }
    }
    return this.state;
  }

  private async applyPull(res: PullResponse): Promise<void> {
    const tables = pullTables(this.db);
    await this.db.transaction("rw", this.db.tables, async () => {
      for (const [name, change] of Object.entries(res.tables)) {
        const table = tables[name];
        if (!table) continue;
        if (change.rows.length) await table.bulkPut(change.rows);
        if (change.deleted.length) await table.bulkDelete(change.deleted);
      }
      await setMeta(this.db, "cursor", res.cursor);
    });
  }
}

const BACKOFF_MS = [2_000, 5_000, 15_000, 60_000, 300_000];

/** How long to wait before the next round. `failures` = rounds in a row that could not reach Blink. */
export function nextDelay(state: Pick<SyncState, "connectivity" | "pending" | "problem">, failures: number): number {
  if (state.connectivity === "offline" || state.problem) {
    return BACKOFF_MS[Math.min(Math.max(failures, 1), BACKOFF_MS.length) - 1];
  }
  return state.pending > 0 ? 30_000 : 120_000;
}

/**
 * Keeps a till syncing while the app is open. Returns `stop`.
 * Only one tab per store syncs at a time (Web Locks), so two POS windows never send the same queue.
 */
export function startSyncLoop(engine: SyncEngine, lockName: string): { stop(): void; kick(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let failures = 0;

  const run = async () => {
    if (stopped) return;
    clearTimeout(timer);
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    const state = locks
      ? await locks.request(lockName, { ifAvailable: true }, async (lock) => (lock ? engine.syncOnce() : engine.getState()))
      : await engine.syncOnce();
    failures = state.connectivity === "offline" || state.problem ? failures + 1 : 0;
    if (!stopped) timer = setTimeout(run, nextDelay(state, failures));
  };

  const kick = () => {
    failures = 0;
    void run();
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") kick();
  };
  window.addEventListener("online", kick);
  document.addEventListener("visibilitychange", onVisible);
  void run();

  return {
    kick,
    stop() {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", kick);
      document.removeEventListener("visibilitychange", onVisible);
    },
  };
}
```

- [ ] **Step 4: Run, expect pass; commit**

```bash
npx vitest run src/lib/offline && npm run typecheck
git add -A && git commit -m "feat(offline): sync engine (push, pull, backoff, single tab)"
```
Expected: all `src/lib/offline` tests pass (db 2, outbox 4, transport 6, engine 10).

---

## Task 12: Bridge and middleware (POS)

**Files:**
- Create: `src/lib/blink/sync-proxy.ts`, `src/app/sync-api/push/route.ts`, `src/app/sync-api/pull/route.ts`, `src/app/sync-api/beat/route.ts`
- Modify: `src/middleware.ts`

- [ ] **Step 1: Proxy helper** — `src/lib/blink/sync-proxy.ts`

```ts
import "server-only";

import { cookies } from "next/headers";

import { blinkBaseUrl } from "@/lib/blink/client";
import { POS_AT_COOKIE } from "@/lib/blink/cookies";

const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * `/sync-api/*` -> blink-server `/pos/sync/*` with the httpOnly POS token. The browser never sees the token.
 * These routes are NOT under `/api` on purpose: `src/middleware.ts` skips `/api`, and the middleware is
 * what silently refreshes the 12 h access token. blink-server enforces every rule; this only forwards.
 */
export async function forwardSync(path: string, init: { method?: "GET" | "POST"; body?: string } = {}): Promise<Response> {
  const token = (await cookies()).get(POS_AT_COOKIE)?.value;
  if (!token) return json(401, { error: "You are not signed in.", code: "unauthorized" });
  let res: Response;
  try {
    res = await fetch(`${blinkBaseUrl()}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body,
      cache: "no-store",
    });
  } catch {
    return json(502, { error: "Could not reach the server.", code: "network" });
  }
  return new Response(res.body, {
    status: res.status,
    headers: { "Content-Type": res.headers.get("content-type") ?? "application/json", "Cache-Control": "no-store" },
  });
}
```

- [ ] **Step 2: Three route handlers**

`src/app/sync-api/beat/route.ts`
```ts
import { forwardSync } from "@/lib/blink/sync-proxy";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return forwardSync("/pos/sync/heartbeat", { method: "POST", body: await req.text() });
}
```

`src/app/sync-api/push/route.ts`
```ts
import { forwardSync } from "@/lib/blink/sync-proxy";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return forwardSync("/pos/sync/push", { method: "POST", body: await req.text() });
}
```

`src/app/sync-api/pull/route.ts`
```ts
import { forwardSync } from "@/lib/blink/sync-proxy";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const cursor = new URL(req.url).searchParams.get("cursor");
  return forwardSync(`/pos/sync/pull${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
}
```

- [ ] **Step 3: Middleware** — `src/middleware.ts`. Replace the single line `if (!signedIn) return redirectTo(request, "/login", true);` with:

```ts
  // Background sync (`/sync-api/*`): it gets the silent token refresh above like any page, but it is a
  // fetch, not a page: answer JSON instead of redirecting, and let it through while the till is locked
  // (blink-server allows the three sync endpoints on a locked session).
  const isSyncApi = pathname.startsWith("/sync-api/");
  if (!signedIn) {
    return isSyncApi
      ? NextResponse.json({ error: "You are not signed in.", code: "unauthorized" }, { status: 401 })
      : redirectTo(request, "/login", true);
  }
  if (isSyncApi) return finish(NextResponse.next({ request }));
```

And add the sync centre to `protectedRoutes`, **before** `{ path: "/settings", … }` and next to the other `/settings/*` entries:

```ts
  { path: "/settings/sync", roles: ALL },
```

- [ ] **Step 4: Verify by hand** (needs `BLINK_API_URL` in `.env`; before the server is deployed the answer is 404 from blink-server, which still proves the bridge)

```bash
npm run typecheck && npm run dev
curl -s -i http://localhost:3100/sync-api/pull | head -12
```
Expected: `HTTP/1.1 401` and `{"error":"You are not signed in.","code":"unauthorized"}` (JSON, not a redirect to `/login`).

- [ ] **Step 5: Commit**

```bash
git add -A && git commit -m "feat(offline): /sync-api bridge with silent token refresh"
```

---

## Task 13: Text in three languages (POS)

**Files:**
- Create: `src/locales/en/sync.json`, `src/locales/fr/sync.json`, `src/locales/ar/sync.json`
- Modify: `src/lib/i18n.ts`, `src/locales/{en,fr,ar}/sidebar.json`, `src/lib/nav-model.ts`

- [ ] **Step 1: English** — `src/locales/en/sync.json`

```json
{
    "sync.pill.synced": "Synced",
    "sync.pill.checking": "Checking…",
    "sync.pill.offline": "Offline",
    "sync.pill.offline_waiting": "Offline · {{count}} waiting",
    "sync.pill.waiting": "{{count}} waiting",
    "sync.pill.syncing": "Syncing {{done}} of {{total}}",
    "sync.pill.problem": "Sync problem",
    "sync.toast.offline_title": "You are offline",
    "sync.toast.offline_body": "Your work is saved on this PC and will be sent when the internet is back.",
    "sync.toast.online_title": "Back online",
    "sync.toast.online_body_waiting": "Sending {{count}} saved records…",
    "sync.toast.online_body_none": "Everything is up to date.",
    "sync.centre.title": "Sync",
    "sync.centre.subtitle": "What this till has saved, and what Blink has received.",
    "sync.centre.status": "Status",
    "sync.centre.last_sync": "Last sync",
    "sync.centre.never": "Never",
    "sync.centre.this_till": "This till",
    "sync.centre.till_number": "Till no. {{code}}",
    "sync.centre.waiting": "Waiting to be sent",
    "sync.centre.sync_now": "Sync now",
    "sync.centre.syncing": "Syncing…",
    "sync.centre.install": "Install Blink POS on this PC",
    "sync.centre.install_hint": "The installed app opens without internet and keeps its data safer.",
    "sync.centre.queue": "Recent records",
    "sync.centre.queue_empty": "Nothing has been queued on this till yet.",
    "sync.centre.col_time": "Time",
    "sync.centre.col_kind": "Record",
    "sync.centre.col_state": "State",
    "sync.centre.test_record": "Send test record",
    "sync.centre.tills": "Tills of this store",
    "sync.centre.last_seen": "Last seen",
    "sync.centre.rename": "Rename",
    "sync.centre.rename_title": "Name of this till",
    "sync.centre.save": "Save",
    "sync.centre.cancel": "Cancel",
    "sync.centre.rename_failed": "The name could not be saved. Check the internet and try again.",
    "sync.state.pending": "Waiting",
    "sync.state.applied": "Sent",
    "sync.state.review": "Sent, to review",
    "sync.state.rejected": "Refused",
    "sync.kind.sync.ping": "Test record",
    "sync.problem.auth": "This till is signed out. Sign in again to send its saved records; nothing is lost.",
    "sync.problem.locked": "The till is locked. Unlock it to continue syncing.",
    "sync.problem.device_retired": "The store owner retired this till. Ask them to enable it again in Sync.",
    "sync.problem.server": "Blink could not accept the records right now. The till will try again by itself.",
    "sync.offline_page.title": "This page needs internet",
    "sync.offline_page.body": "It will open again when the connection is back. Your saved work is safe on this PC.",
    "sync.offline_page.retry": "Try again",
    "sync.offline_page.till": "Back to the till"
}
```

- [ ] **Step 2: French** — `src/locales/fr/sync.json`

```json
{
    "sync.pill.synced": "Synchronisé",
    "sync.pill.checking": "Vérification…",
    "sync.pill.offline": "Hors ligne",
    "sync.pill.offline_waiting": "Hors ligne · {{count}} en attente",
    "sync.pill.waiting": "{{count}} en attente",
    "sync.pill.syncing": "Synchronisation {{done}} sur {{total}}",
    "sync.pill.problem": "Problème de synchronisation",
    "sync.toast.offline_title": "Vous êtes hors ligne",
    "sync.toast.offline_body": "Votre travail est enregistré sur ce PC et sera envoyé au retour d'internet.",
    "sync.toast.online_title": "De retour en ligne",
    "sync.toast.online_body_waiting": "Envoi de {{count}} enregistrements…",
    "sync.toast.online_body_none": "Tout est à jour.",
    "sync.centre.title": "Synchronisation",
    "sync.centre.subtitle": "Ce que cette caisse a enregistré, et ce que Blink a reçu.",
    "sync.centre.status": "État",
    "sync.centre.last_sync": "Dernière synchronisation",
    "sync.centre.never": "Jamais",
    "sync.centre.this_till": "Cette caisse",
    "sync.centre.till_number": "Caisse n° {{code}}",
    "sync.centre.waiting": "En attente d'envoi",
    "sync.centre.sync_now": "Synchroniser",
    "sync.centre.syncing": "Synchronisation…",
    "sync.centre.install": "Installer Blink POS sur ce PC",
    "sync.centre.install_hint": "L'application installée s'ouvre sans internet et protège mieux ses données.",
    "sync.centre.queue": "Enregistrements récents",
    "sync.centre.queue_empty": "Rien n'a encore été mis en attente sur cette caisse.",
    "sync.centre.col_time": "Heure",
    "sync.centre.col_kind": "Enregistrement",
    "sync.centre.col_state": "État",
    "sync.centre.test_record": "Envoyer un enregistrement test",
    "sync.centre.tills": "Caisses de ce magasin",
    "sync.centre.last_seen": "Vue pour la dernière fois",
    "sync.centre.rename": "Renommer",
    "sync.centre.rename_title": "Nom de cette caisse",
    "sync.centre.save": "Enregistrer",
    "sync.centre.cancel": "Annuler",
    "sync.centre.rename_failed": "Le nom n'a pas pu être enregistré. Vérifiez internet et réessayez.",
    "sync.state.pending": "En attente",
    "sync.state.applied": "Envoyé",
    "sync.state.review": "Envoyé, à vérifier",
    "sync.state.rejected": "Refusé",
    "sync.kind.sync.ping": "Enregistrement test",
    "sync.problem.auth": "Cette caisse est déconnectée. Reconnectez-vous pour envoyer ses enregistrements ; rien n'est perdu.",
    "sync.problem.locked": "La caisse est verrouillée. Déverrouillez-la pour continuer la synchronisation.",
    "sync.problem.device_retired": "Le propriétaire a désactivé cette caisse. Demandez-lui de la réactiver dans Synchronisation.",
    "sync.problem.server": "Blink n'a pas pu accepter les enregistrements pour le moment. La caisse réessaiera toute seule.",
    "sync.offline_page.title": "Cette page a besoin d'internet",
    "sync.offline_page.body": "Elle s'ouvrira au retour de la connexion. Votre travail enregistré est en sécurité sur ce PC.",
    "sync.offline_page.retry": "Réessayer",
    "sync.offline_page.till": "Retour à la caisse"
}
```

- [ ] **Step 3: Arabic** — `src/locales/ar/sync.json`

```json
{
    "sync.pill.synced": "تمت المزامنة",
    "sync.pill.checking": "جارٍ التحقق…",
    "sync.pill.offline": "بدون انترنيت",
    "sync.pill.offline_waiting": "بدون انترنيت · {{count}} في الانتظار",
    "sync.pill.waiting": "{{count}} في الانتظار",
    "sync.pill.syncing": "مزامنة {{done}} من {{total}}",
    "sync.pill.problem": "مشكلة في المزامنة",
    "sync.toast.offline_title": "أنت بدون انترنيت",
    "sync.toast.offline_body": "عملك محفوظ على هذا الحاسوب وسيُرسل عند عودة الانترنيت.",
    "sync.toast.online_title": "عاد الاتصال",
    "sync.toast.online_body_waiting": "جارٍ إرسال {{count}} من السجلات المحفوظة…",
    "sync.toast.online_body_none": "كل شيء محدَّث.",
    "sync.centre.title": "المزامنة",
    "sync.centre.subtitle": "ما حفظه هذا الصندوق، وما استلمته Blink.",
    "sync.centre.status": "الحالة",
    "sync.centre.last_sync": "آخر مزامنة",
    "sync.centre.never": "أبداً",
    "sync.centre.this_till": "هذا الصندوق",
    "sync.centre.till_number": "الصندوق رقم {{code}}",
    "sync.centre.waiting": "في انتظار الإرسال",
    "sync.centre.sync_now": "زامِن الآن",
    "sync.centre.syncing": "جارٍ المزامنة…",
    "sync.centre.install": "ثبّت Blink POS على هذا الحاسوب",
    "sync.centre.install_hint": "التطبيق المثبَّت يفتح بدون انترنيت ويحفظ بياناته بأمان أكبر.",
    "sync.centre.queue": "السجلات الأخيرة",
    "sync.centre.queue_empty": "لم يوضع شيء في الانتظار على هذا الصندوق بعد.",
    "sync.centre.col_time": "الوقت",
    "sync.centre.col_kind": "السجل",
    "sync.centre.col_state": "الحالة",
    "sync.centre.test_record": "أرسل سجلاً تجريبياً",
    "sync.centre.tills": "صناديق هذا المتجر",
    "sync.centre.last_seen": "آخر ظهور",
    "sync.centre.rename": "إعادة التسمية",
    "sync.centre.rename_title": "اسم هذا الصندوق",
    "sync.centre.save": "حفظ",
    "sync.centre.cancel": "إلغاء",
    "sync.centre.rename_failed": "تعذّر حفظ الاسم. تحقق من الانترنيت وحاول مجدداً.",
    "sync.state.pending": "في الانتظار",
    "sync.state.applied": "أُرسل",
    "sync.state.review": "أُرسل، للمراجعة",
    "sync.state.rejected": "مرفوض",
    "sync.kind.sync.ping": "سجل تجريبي",
    "sync.problem.auth": "هذا الصندوق غير مسجَّل الدخول. سجّل الدخول من جديد لإرسال سجلاته المحفوظة؛ لم يضع شيء.",
    "sync.problem.locked": "الصندوق مقفل. افتحه لمتابعة المزامنة.",
    "sync.problem.device_retired": "أوقف صاحب المتجر هذا الصندوق. اطلب منه إعادة تفعيله من صفحة المزامنة.",
    "sync.problem.server": "تعذّر على Blink قبول السجلات الآن. سيحاول الصندوق مجدداً تلقائياً.",
    "sync.offline_page.title": "هذه الصفحة تحتاج إلى الانترنيت",
    "sync.offline_page.body": "ستفتح عند عودة الاتصال. عملك المحفوظ آمن على هذا الحاسوب.",
    "sync.offline_page.retry": "حاول مجدداً",
    "sync.offline_page.till": "العودة إلى الصندوق"
}
```

- [ ] **Step 4: Register** — `src/lib/i18n.ts`: next to the three `invoiceScan*` imports add

```ts
import syncEN from '@/locales/en/sync.json';
import syncFR from '@/locales/fr/sync.json';
import syncAR from '@/locales/ar/sync.json';
```
and add `...syncEN,` / `...syncFR,` / `...syncAR,` as the last spread of the `en` / `fr` / `ar` `translation` objects.

- [ ] **Step 5: Sidebar entry** — add `"sidebar.sync": "Sync"` (en), `"sidebar.sync": "Synchronisation"` (fr), `"sidebar.sync": "المزامنة"` (ar) to the three `sidebar.json` files. In `src/lib/nav-model.ts`, add `RefreshCw` to the `lucide-react` import and insert this line directly above the `/settings/backup` entry (`ALL` is already defined at the top of that file):

```ts
      { href: "/settings/sync", labelKey: "sidebar.sync", icon: RefreshCw, roles: ALL },
```

- [ ] **Step 6: Verify and commit**

```bash
npm run typecheck && npm test
git add -A && git commit -m "feat(offline): sync texts (en, fr, ar) and sidebar entry"
```
Expected: all tests pass, including the existing locale-parity and nav-model tests. If a nav-model test lists every entry, add the new one to its expectation.

---

## Task 14: Sync provider and status pill (POS)

**Files:**
- Create: `src/context/sync-context.tsx`, `src/components/sync/sync-pill.tsx`
- Modify: `src/components/root-layout-client.tsx`, `src/components/main-layout.tsx`

- [ ] **Step 1: Provider** — `src/context/sync-context.tsx`

```tsx
"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { PosLocalDb } from "@/lib/offline/db";
import { INITIAL_SYNC_STATE, SyncEngine, startSyncLoop, type SyncState } from "@/lib/offline/engine";
import { enqueue as enqueueOp, type EnqueueInput } from "@/lib/offline/outbox";
import { httpTransport } from "@/lib/offline/transport";

interface SyncContextValue {
  state: SyncState;
  /** The local database of the signed-in store; null while signed out. */
  db: PosLocalDb | null;
  syncNow: () => void;
  /** Queue a change and start sending it. The only way screens write once they are offline-capable. */
  enqueue: (input: EnqueueInput) => Promise<void>;
}

const SyncContext = createContext<SyncContextValue>({
  state: INITIAL_SYNC_STATE,
  db: null,
  syncNow: () => {},
  enqueue: async () => {},
});

export const useSync = () => useContext(SyncContext);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const storeId = user?.storeId ?? null;
  const { toast } = useToast();
  const { t } = useTranslation();
  const [state, setState] = useState<SyncState>(INITIAL_SYNC_STATE);
  const [db, setDb] = useState<PosLocalDb | null>(null);
  const live = useRef<{ engine: SyncEngine; kick: () => void } | null>(null);

  useEffect(() => {
    if (!storeId || typeof indexedDB === "undefined") return;
    const local = new PosLocalDb(storeId);
    const engine = new SyncEngine(local, httpTransport());
    const unsubscribe = engine.subscribe(setState);
    const loop = startSyncLoop(engine, `blink-pos-sync:${storeId}`);
    live.current = { engine, kick: loop.kick };
    setDb(local);
    // Ask the browser not to evict this till's data when the disk is low.
    void navigator.storage?.persist?.().catch(() => false);
    return () => {
      loop.stop();
      unsubscribe();
      live.current = null;
      setDb(null);
      setState(INITIAL_SYNC_STATE);
      local.close();
    };
  }, [storeId]);

  // Say it once when the connection drops or returns (not on the first check after opening the app).
  const previous = useRef<SyncState["connectivity"]>("unknown");
  useEffect(() => {
    const before = previous.current;
    previous.current = state.connectivity;
    if (before === "online" && state.connectivity === "offline") {
      toast({ title: t("sync.toast.offline_title"), description: t("sync.toast.offline_body") });
    } else if (before === "offline" && state.connectivity === "online") {
      toast({
        title: t("sync.toast.online_title"),
        description: state.pending > 0 ? t("sync.toast.online_body_waiting", { count: state.pending }) : t("sync.toast.online_body_none"),
      });
    }
  }, [state.connectivity, state.pending, toast, t]);

  const syncNow = useCallback(() => live.current?.kick(), []);

  const enqueue = useCallback(
    async (input: EnqueueInput) => {
      if (!db || !live.current) throw new Error("The local database is not ready.");
      await enqueueOp(db, input);
      await live.current.engine.refreshPending();
      live.current.kick();
    },
    [db]
  );

  return <SyncContext.Provider value={{ state, db, syncNow, enqueue }}>{children}</SyncContext.Provider>;
}
```

- [ ] **Step 2: Mount the provider** — `src/components/root-layout-client.tsx`: import `SyncProvider` from `@/context/sync-context` and wrap the children of `SoundProvider`:

```tsx
                <SoundProvider>
                  <SyncProvider>
                    <ProductExpirationNotifier />
                    {children}
                    <Toaster />
                  </SyncProvider>
                </SoundProvider>
```

- [ ] **Step 3: The pill** — `src/components/sync/sync-pill.tsx`

```tsx
"use client";

import Link from "next/link";
import { AlertTriangle, Cloud, CloudOff, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useSync } from "@/context/sync-context";
import type { SyncState } from "@/lib/offline/engine";
import { cn } from "@/lib/utils";

type Look = { icon: typeof Cloud; label: string; tone: string; spin?: boolean };

function look(s: SyncState, t: (k: string, o?: Record<string, unknown>) => string): Look {
  if (s.problem) return { icon: AlertTriangle, label: t("sync.pill.problem"), tone: "text-red-600 border-red-200 bg-red-50 dark:bg-red-950/40" };
  if (s.phase === "pushing" && s.total > 0) {
    return { icon: RefreshCw, label: t("sync.pill.syncing", { done: s.done, total: s.total }), tone: "text-sky-700 border-sky-200 bg-sky-50 dark:bg-sky-950/40", spin: true };
  }
  if (s.connectivity === "offline") {
    return {
      icon: CloudOff,
      label: s.pending > 0 ? t("sync.pill.offline_waiting", { count: s.pending }) : t("sync.pill.offline"),
      tone: "text-amber-700 border-amber-200 bg-amber-50 dark:bg-amber-950/40",
    };
  }
  if (s.connectivity === "unknown") return { icon: Cloud, label: t("sync.pill.checking"), tone: "text-muted-foreground border-border bg-transparent" };
  if (s.pending > 0) return { icon: RefreshCw, label: t("sync.pill.waiting", { count: s.pending }), tone: "text-sky-700 border-sky-200 bg-sky-50 dark:bg-sky-950/40" };
  return { icon: Cloud, label: t("sync.pill.synced"), tone: "text-emerald-700 border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40" };
}

/** Header status: Synced / Offline · N waiting / Syncing a of b / Sync problem. Opens the sync centre. */
export function SyncPill() {
  const { t } = useTranslation();
  const { state } = useSync();
  const { icon: Icon, label, tone, spin } = look(state, t as never);
  const pct = state.phase === "pushing" && state.total > 0 ? Math.round((state.done / state.total) * 100) : null;

  return (
    <Link
      href="/settings/sync"
      aria-label={label}
      title={label}
      className={cn("relative flex h-8 items-center gap-1.5 overflow-hidden rounded-full border px-2.5 text-xs font-medium transition-colors", tone)}
    >
      <Icon className={cn("h-4 w-4 shrink-0", spin && "animate-spin")} aria-hidden />
      <span className="hidden whitespace-nowrap sm:inline" aria-live="polite">{label}</span>
      {pct !== null && <span className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-current rtl:origin-right" style={{ transform: `scaleX(${pct / 100})` }} aria-hidden />}
    </Link>
  );
}
```

- [ ] **Step 4: Put it in the header** — `src/components/main-layout.tsx`: import `SyncPill` from `@/components/sync/sync-pill` and add it as the first item of the right-hand group:

```tsx
          <div className="flex flex-1 items-center justify-end gap-1 sm:gap-2">
            {user && <SyncPill />}
            {user && <QuickCreateMenu />}
```

- [ ] **Step 5: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test
git add -A && git commit -m "feat(offline): sync provider and header status pill"
```
Expected: all pass (the RTL class test included). If `rtl-classes.test.ts` flags `inset-x-0`, `origin-left` or `rtl:origin-right`, replace the progress `<span>` with `<span className="absolute bottom-0 start-0 h-0.5 bg-current" style={{ width: `${pct}%` }} aria-hidden />`.

---

## Task 15: Sync centre (POS)

**Files:**
- Create: `src/app/settings/sync/page.tsx`, `src/app/settings/sync/actions.ts`, `src/components/sync/sync-centre.tsx`, `src/components/sync/use-install-prompt.ts`

- [ ] **Step 1: Server actions (online-only: tills list and rename)** — `src/app/settings/sync/actions.ts`

```ts
"use server";

import { getSession } from "@/lib/auth";
import { blinkFetch } from "@/lib/blink/client";

export interface TillRow {
  id: string;
  code: number;
  name: string;
  lastSeenAt: string | null;
  pending: number;
  retired: boolean;
}

interface ApiDevice {
  id: string;
  code: number;
  name: string;
  last_seen_at: string | null;
  pending_count: number;
  retired_at: string | null;
}

const toTill = (d: ApiDevice): TillRow => ({ id: d.id, code: d.code, name: d.name, lastSeenAt: d.last_seen_at, pending: d.pending_count, retired: !!d.retired_at });

/** Tills of this store (owner / manager). Empty when offline or not allowed: the page still works. */
export async function getTills(): Promise<TillRow[]> {
  if (!(await getSession())) return [];
  try {
    const res = await blinkFetch<{ devices: ApiDevice[] }>("/pos/sync/devices");
    return res.devices.map(toTill);
  } catch {
    return [];
  }
}

export async function renameTill(id: string, name: string): Promise<{ success: boolean }> {
  if (!(await getSession())) return { success: false };
  const trimmed = name.trim().slice(0, 40);
  if (!trimmed) return { success: false };
  try {
    await blinkFetch(`/pos/sync/devices/${encodeURIComponent(id)}`, { method: "PATCH", body: { name: trimmed } });
    return { success: true };
  } catch {
    return { success: false };
  }
}
```

- [ ] **Step 2: Install prompt hook** — `src/components/sync/use-install-prompt.ts`

```ts
"use client";

import { useCallback, useEffect, useState } from "react";

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
}

/** Chrome/Edge "install this app" prompt. `install` is null when already installed or not offered. */
export function useInstallPrompt(): { install: (() => Promise<void>) | null } {
  const [event, setEvent] = useState<InstallEvent | null>(null);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
    };
    const onInstalled = () => setEvent(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    await event?.prompt();
    setEvent(null);
  }, [event]);

  return { install: event ? install : null };
}
```

- [ ] **Step 3: The centre** — `src/components/sync/sync-centre.tsx`

```tsx
"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { Download, Pencil, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { getTills, renameTill, type TillRow } from "@/app/settings/sync/actions";
import { SyncPill } from "@/components/sync/sync-pill";
import { useInstallPrompt } from "@/components/sync/use-install-prompt";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useToast } from "@/hooks/use-toast";
import { getMeta } from "@/lib/offline/db";
import type { OutboxOp, SyncDevice } from "@/lib/offline/types";

const STATE_TONE: Record<OutboxOp["status"], string> = {
  pending: "text-amber-700",
  applied: "text-emerald-700",
  review: "text-sky-700",
  rejected: "text-red-600",
};

export function SyncCentre() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { state, db, syncNow, enqueue } = useSync();
  const { install } = useInstallPrompt();
  const { toast } = useToast();
  const debug = useSearchParams().get("debug") === "1";
  const canManage = user?.posRole === "owner" || user?.posRole === "manager";

  const ops = useLiveQuery(async () => (db ? db.outbox.orderBy("seq").reverse().limit(100).toArray() : []), [db]) ?? [];
  const device = useLiveQuery(async () => (db ? ((await getMeta<SyncDevice>(db, "device")) ?? null) : null), [db, state.lastSyncAt]) ?? null;

  const [tills, setTills] = useState<TillRow[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  useEffect(() => {
    if (canManage && state.connectivity === "online") void getTills().then(setTills);
  }, [canManage, state.connectivity, state.lastSyncAt]);

  const time = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(i18n.language, { dateStyle: "short", timeStyle: "short" }) : t("sync.centre.never");

  const saveName = async (id: string) => {
    const res = await renameTill(id, name);
    if (!res.success) {
      toast({ variant: "destructive", title: t("sync.centre.rename_failed") });
      return;
    }
    setEditing(null);
    setTills(await getTills());
    syncNow();
  };

  const busy = state.phase !== "idle";

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
      <div>
        <h1 className="font-poppins text-2xl font-semibold">{t("sync.centre.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("sync.centre.subtitle")}</p>
      </div>

      <Card>
        <CardContent className="grid gap-4 p-4 sm:grid-cols-4 sm:p-6">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t("sync.centre.status")}</span>
            <span className="w-fit"><SyncPill /></span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t("sync.centre.last_sync")}</span>
            <span className="text-sm font-medium">{time(state.lastSyncAt)}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t("sync.centre.this_till")}</span>
            <span className="text-sm font-medium">{device ? `${device.name} · ${t("sync.centre.till_number", { code: device.code })}` : "—"}</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{t("sync.centre.waiting")}</span>
            <span className="text-sm font-medium tabular-nums">{state.pending}</span>
          </div>
          {state.problem && <p className="text-sm text-red-600 sm:col-span-4">{t(`sync.problem.${state.problem}`)}</p>}
          <div className="flex flex-wrap gap-2 sm:col-span-4">
            <Button onClick={syncNow} disabled={busy}>
              <RefreshCw className={busy ? "h-4 w-4 animate-spin" : "h-4 w-4"} aria-hidden />
              {busy ? t("sync.centre.syncing") : t("sync.centre.sync_now")}
            </Button>
            {install && (
              <Button variant="outline" onClick={() => void install()} title={t("sync.centre.install_hint")}>
                <Download className="h-4 w-4" aria-hidden />
                {t("sync.centre.install")}
              </Button>
            )}
            {debug && (
              <Button variant="outline" onClick={() => void enqueue({ kind: "sync.ping", payload: { at: Date.now() } })}>
                {t("sync.centre.test_record")}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {canManage && tills.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("sync.centre.tills")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col divide-y p-0">
            {tills.map((till) => (
              <div key={till.id} className="flex flex-wrap items-center gap-2 px-4 py-3 sm:px-6">
                {editing === till.id ? (
                  <>
                    <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label={t("sync.centre.rename_title")} className="h-8 max-w-56" autoFocus />
                    <Button size="sm" onClick={() => void saveName(till.id)}>{t("sync.centre.save")}</Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>{t("sync.centre.cancel")}</Button>
                  </>
                ) : (
                  <>
                    <span className="text-sm font-medium">{till.name}</span>
                    <span className="text-xs text-muted-foreground">{t("sync.centre.till_number", { code: till.code })}</span>
                    <span className="ms-auto text-xs text-muted-foreground">{t("sync.centre.last_seen")}: {time(till.lastSeenAt)}</span>
                    <Button size="icon" variant="ghost" aria-label={t("sync.centre.rename")} onClick={() => { setEditing(till.id); setName(till.name); }}>
                      <Pencil className="h-4 w-4" aria-hidden />
                    </Button>
                  </>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("sync.centre.queue")}</CardTitle>
          {ops.length === 0 && <CardDescription>{t("sync.centre.queue_empty")}</CardDescription>}
        </CardHeader>
        {ops.length > 0 && (
          <CardContent className="p-0">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="px-4 py-2 text-start font-medium sm:px-6">{t("sync.centre.col_time")}</th>
                  <th className="px-4 py-2 text-start font-medium">{t("sync.centre.col_kind")}</th>
                  <th className="px-4 py-2 text-start font-medium sm:px-6">{t("sync.centre.col_state")}</th>
                </tr>
              </thead>
              <tbody>
                {ops.map((op) => (
                  <tr key={op.opId} className="border-b last:border-0">
                    <td className="px-4 py-2 tabular-nums sm:px-6">{time(op.occurredAt)}</td>
                    <td className="px-4 py-2">{t(`sync.kind.${op.kind}`, { defaultValue: op.kind })}</td>
                    <td className={`px-4 py-2 sm:px-6 ${STATE_TONE[op.status]}`}>
                      {t(`sync.state.${op.status}`)}
                      {op.error ? <span className="block text-xs text-muted-foreground"><bdi>{op.error}</bdi></span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
```

Note: the key `sync.kind.sync.ping` contains dots. The locale files are flat (every key is a full dotted string) and i18next falls back to the flat key, which is how every other namespace in this app resolves. Check it in the browser: the queue row must read "Test record", not `sync.ping`. If it shows `sync.ping`, rename the key to `sync.kind_sync_ping` in the three files and use ``t(`sync.kind_${op.kind.replace(".", "_")}`, { defaultValue: op.kind })``.

- [ ] **Step 4: The page** — `src/app/settings/sync/page.tsx`

```tsx
import { Suspense } from "react";
import { redirect } from "next/navigation";

import { AuthGuard } from "@/components/auth-guard";
import { MainLayout } from "@/components/main-layout";
import { SyncCentre } from "@/components/sync/sync-centre";
import { getSession } from "@/lib/auth";

export const metadata = { title: "Sync" };

/** Thin page: everything shown comes from the till's local database, so it also opens offline once visited. */
export default async function SyncPage() {
  if (!(await getSession())) redirect("/login");
  return (
    <AuthGuard>
      <MainLayout>
        <Suspense fallback={null}>
          <SyncCentre />
        </Suspense>
      </MainLayout>
    </AuthGuard>
  );
}
```

- [ ] **Step 5: Verify and commit**

```bash
npm run typecheck && npm run lint && npm test && npm run build
git add -A && git commit -m "feat(offline): sync centre (queue, tills, install, sync now)"
```
Expected: all pass.

---

## Task 16: End-to-end check and hand-off

**Needs:** the user has applied `20261206120000_pos_offline_sync.sql` and deployed blink-server from `feat/pos-offline` (or runs it locally with `npm run dev` and `BLINK_API_URL` pointing at it). **Stop and ask the user if this is not done.** Do not apply the migration or deploy yourself.

- [ ] **Step 1: Run the POS as it will ship**

```bash
cd ~/safwanPos-wt/pos-offline && npm run build && npm start
```
Open `http://localhost:3100` in Chrome, sign in, reload once.

- [ ] **Step 2: Checklist** — tick each line only after seeing it.

| # | Do | See |
|---|---|---|
| 1 | Open `/settings/sync?debug=1` | Pill "Synced". "This till" shows a name and "Till no. 1". Last sync has a time. |
| 2 | Click "Send test record" | A row appears as "Waiting", then "Sent" within about a second. Pill returns to "Synced". |
| 3 | In Supabase SQL (read-only): `select kind, status, seq from pos_sync_ops order by received_at desc limit 3;` | One `sync.ping` / `applied` row per click. |
| 4 | DevTools → Network → Offline. Click "Send test record" 5 times. | Within 2 minutes (or click "Sync now"): toast "You are offline", pill "Offline · 5 waiting", 5 rows "Waiting". |
| 5 | Reload the page while offline. | The static "needs internet" page (`/offline.html`), in the POS language. Go back online and open `/settings/sync`: the 5 rows are still there. (After the review, the service worker caches no pages in stage 0; pages open offline from stage 1.) |
| 6 | Close the tab, open `http://localhost:3100/reports` offline. | The "This page needs internet" page. |
| 7 | Network → Online, open `/settings/sync`. | Toast "Back online", pill "Syncing…" then "Synced", all rows "Sent". |
| 8 | Repeat query 3. | Exactly 6 `sync.ping` rows in total (1 + 5), `seq` 1–6: none missing, none twice. |
| 9 | Offline, 3 test records. Online. In DevTools → Network, right-click the `push` request → "Replay XHR". | The replayed answer has `"duplicate": true` for all three. Query 3 still shows 9 rows. |
| 10 | Open a second tab on `/settings/sync?debug=1`, send a record in each. | Both show "Sent"; the server has one row per record. |
| 11 | Lock the till (header lock button), wait 2 minutes, then `select last_seen_at from pos_devices;` | `last_seen_at` moved while locked. |
| 12 | As owner, rename the till. | New name in "This till" after the next sync. |
| 13 | Switch language to Arabic. | Pill, centre and offline page are in Arabic, right-to-left, nothing overflowing. |
| 14 | Address bar → install icon (or the "Install" button). Close Chrome, start "Blink POS" from the Start menu with Wi-Fi off. | The app opens to the static offline page, not a browser error. |

- [ ] **Step 3: Update the wiki** — in `~/Documents/Obsidian Vault/blink/wiki/entities/blink-pos.md`, replace the "NOT built" note of the offline section with what was built (branches, migration name, endpoints, `/sync-api` bridge, how to add a handler / pull table, the spike result), update `wiki/index.md` if needed, and append one line to `wiki/log.md`.

- [ ] **Step 4: Report to the user**: checklist results (any line that failed, with what was seen), the spike verdict (GO / NO-GO), and that both branches are committed locally, not pushed, not deployed.

---

## After the review (2026-12-05)

Tasks 1 and 3–15 are implemented on `feat/pos-offline` in both worktrees (POS 10 commits, server 6). One review pass changed the plan's code in these ways; the branches are the truth where they differ from the task text above:
- **Service worker caches static assets only** (`/_next/static`, images, fonts, audio). Pages, RSC and `/api` are network-only: stage 0 pages still carry shop data, and `defaultCache` kept them (and a backup download) for 24 h.
- **The offline page is `public/offline.html`** (static, three languages, no user in it). `src/app/~offline` and the `sync.offline_page.*` keys are gone.
- **Task 2 (spike)** must add page caching back for its lab routes only (use `defaultCache` in a local, uncommitted `sw.ts`).
- Sync requests time out (20 s / 30 s); a busy Web Lock retries in 5 s; a head operation retried 5 times shows "Sync problem".
- `runOps` never throws on `claim` / `finish` failures; the bridge forwards the till's browser as `X-Till-User-Agent`; a till registered to another store answers 403 `device_store_mismatch`.

Open, not done: Task 2 (spike) and Task 16 (end-to-end) need a signed-in browser; Task 16 also needs the migration applied and the server deployed by the user. Known and deferred: the refresh-token rotation race in blink-server (`refreshPosSession`), and stamping the staff member on each operation (stage 1).

## Self-review (done while writing)

- **Spec coverage, stage 0 row of §11:** spike → Task 2; service worker + install prompt → Tasks 1, 15; local DB → Task 8; outbox + sync engine → Tasks 9–11; server `sync` routes, migration, idempotency → Tasks 3–7; device registration, heartbeat → Tasks 3, 6; status pill, sync centre, needs-internet screen → Tasks 1, 14, 15. Spec §4.4 "one tab syncs" → `startSyncLoop`; "connectivity by heartbeat" → engine; §4.6 bridge → Task 12; §5 clock rule → `correctOccurredAt`; §8 toasts and three languages → Tasks 13, 14.
- **Left for later stages on purpose:** listed under "Scope of this stage".
- **Names checked across tasks:** `SyncOp`/`OpOutcome`/`OpResult`/`RunDeps` (Tasks 4–6); `OutboxOp`, `WireResult`, `PushBody`, `PullResponse`, `BeatResponse` (Tasks 8–11); `enqueue(db, input, now?)`, `pendingOps`, `pendingCount`, `oldestPendingAt`, `applyResults`, `pruneApplied` (Tasks 9, 11, 14); `SyncEngine.syncOnce/subscribe/getState/refreshPending`, `startSyncLoop(engine, lockName)` → `{ stop, kick }` (Tasks 11, 14); wire field names match between `src/validators/pos-sync.ts` and `src/lib/offline/types.ts`.
