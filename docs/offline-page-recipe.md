# Converting a page to work offline: the recipe

Goal: the page opens and works with no internet (reads from this PC, writes are queued and sent later), with the same
behaviour as today when online. This is the template the area agents copy. Two worked examples are at the end:
`/settings/invoice` (a settings form) and `/notifications` + `/notifications/[id]` (a list + an item page).

## What exists (do not rebuild it)

| Piece | Where |
|---|---|
| Stored page answers ("snapshots"), role scrub, size guard, prefetch | `src/lib/offline/snapshots.ts`, table `snapshots` (Dexie schema v8, `db.ts`) |
| Read hook | `src/hooks/use-snapshot.ts` -> `useSnapshot(key, fetcher, opts)` |
| Write helper | `src/lib/offline/api-call.ts` -> `queueApiCall(env, input)`; hook `src/hooks/use-queue-api-call.ts` |
| Cached page shells | `src/lib/offline/thin-pages.ts` (aggregator) + one file per area in `src/lib/offline/thin/` |
| Role gate in the browser | `src/components/offline/offline-role-gate.tsx`, role model in `src/lib/offline/roles.ts` |
| "Saved on this PC" line / "not saved yet" state | `src/components/offline/saved-data-note.tsx` (`SavedDataNote`, `NotSavedYet`) |
| Whole-page "needs internet" block / small control version | `src/components/offline/needs-internet.tsx` (`NeedsInternet`) / `online-only.tsx` (`OnlineOnly`) |
| Sync centre (queue, reasons, Dismiss / Try again) | `src/components/sync/sync-centre.tsx` (already handles `api.call`) |

## The steps

### 1. Make the page thin (server)

The server renders NO shop data: no `await getX()` in `page.tsx`, no props carrying records. The page is only the frame:

```tsx
export default async function RepairsPage() {
  if (!(await getSession())) redirect("/login");          // as the other thin pages do
  return (
    <AuthGuard>
      <MainLayout>
        <OfflineRoleGate>                                  // step 6
          <RepairsPageClient />                            // reads its data with useSnapshot
        </OfflineRoleGate>
      </MainLayout>
    </AuthGuard>
  );
}
```

An item page (`/x/[id]`) must NOT read `params`: one cached shell answers every id. Read the id on the client:
`const id = useRouteId("/repairs")` (`src/hooks/use-route-id.ts`, from the URL). `key` = `null` until the id is there.

Server actions stay as they are. They are now called from the browser through `useSnapshot` / `queueApiCall`.

### 2. Read with `useSnapshot`

```ts
import { useSnapshot } from "@/hooks/use-snapshot";
import { ensureOk, snapKey } from "@/lib/offline/snapshots";

const repairs = useSnapshot<RepairRow[]>(
  snapKey("repairs.list", { status }),                       // key
  async () => ensureOk(await listRepairs({ status })).repairs, // fetcher: throws on failure
  { minRole: "admin_repair", prefetch: (rows) => rows.map((r) => ({ key: snapKey("repairs.item", r.id), data: r })) }
);
// repairs.data, .savedAt, .fromCache, .loading, .notSaved, .error, .refresh()
```

Signature: `useSnapshot<T>(key: string | null, fetcher: () => Promise<T>, opts?: { minRole?: Access; enabled?: boolean; prefetch?: (data: T) => PrefetchEntry[] }): { data: T | null; savedAt: string | null; fromCache: boolean; loading: boolean; notSaved: boolean; error: string | null; refresh: () => Promise<void> }`

Behaviour: stored data shows at once; online, `fetcher()` runs in the background and its answer replaces the stored one
(stale-while-revalidate); it runs again when the connection returns and when a queued write marked the key stale.
Offline, or when the fetch fails for a network reason, the stored value is returned with `fromCache: true`. Nothing stored
and no connection: `notSaved: true` (render `<NotSavedYet onRetry={repairs.refresh} />`). Never throws to the page.
A non-network failure (the server said no) sets `error` and still returns stored data if there is some.

Rules for the fetcher:
* It must THROW on failure. Server actions that return `{ error }` are wrapped with `ensureOk(await action())`
  (`ensureOk` throws `SnapshotFetchError` and narrows the type; `code: "network"` counts as a network failure).
* Return serialisable data (JSON). Dates become strings; keep rows small (a snapshot above 2 MB is not stored).
* Put the filters / page number of the call in the KEY (`snapKey("repairs.list", { status, page })`) so each variant is its own snapshot.
* Put the page header: `<SavedDataNote savedAt={x.savedAt} fromCache={x.fromCache} />` ("Showing what was saved on this PC - 5 minutes ago").

Do not copy snapshot data into `useState` to edit it; use react-hook-form + `reset(values)` (see the invoice form) or derive it.

#### Key naming: `<area>.<thing>[.<id>]`

`repairs.list`, `repairs.list.status=open` (use `snapKey`, params are sorted, empty ones dropped), `repairs.item.<id>`,
`reports.sales.daily`, `settings.invoice`. One prefix per area/thing means `invalidates: ["repairs."]` refreshes all of it.
Helpers: `snapKey(base, idOrParams?)`, `keyMatches(patternOrPrefix*, key)`.

#### minRole table (who may see the snapshot)

The roles are `owner` (the signed-in merchant) and the staff roles `manager`, `cashier`, `repair`. The owner passes everything.
`minRole` takes a group name or an explicit `PosRole[]`; default is `"admin"` (the safe choice). It mirrors `src/middleware.ts`
(`src/lib/offline/roles.ts` has the same table; a contract test fails if they drift).

| `minRole` | Roles | Page families (middleware gate) |
|---|---|---|
| `"owner"` | owner | `/stores`, `/blink-cash`, `/flexy/wallet`, `/earnings`, `/account`, `/settings/backup` |
| `"admin"` | owner, manager | `/dashboard`, `/pricing`, `/notifications`, `/settings/users`, `/settings/offline`, `/settings/sync/review`, `/store`, `/packs`, `/strategy`, `/zakat`, `/purchases/scan` |
| `"admin_repair"` | owner, manager, repair | `/reports`, `/stats`, `/repairs`, `/expenses`, `/income`, `/settings` (and `/settings/invoice`) |
| `"all"` | all four | `/pos`, `/inventory`, `/customers`, `/debts`, `/suppliers`, `/purchases`, `/orders`, `/product-discovery`, `/settings/sync`, `/settings/profile` |
| `["owner","manager","cashier"]` | explicit list | `/flexy` (the one odd gate) |

Use the stricter group when a page mixes data (a cost, a margin, a profit figure is owner/manager data even on an `all` page:
snapshot it under its own key with `minRole: "admin"`). Owner-only figures must use `"owner"`.

What the system does with it:
* A snapshot is only SERVED when the current acting role (the offline acting-staff overlay is already applied by `useAuth()`) may see it.
* When the acting role changes to one that may not (`user.posRole` in `sync-context.tsx`, same trigger as `clearCosts`),
  those snapshots are DELETED from IndexedDB (`scrubSnapshots`), so owner-only figures never sit readable on a cashier's till.
  The patches kept for refused calls are emptied the same way. Not done while the session is still being restored (no user yet).
* Sign-out, store switch and sign-in (`clearLocalSession`) delete the snapshots of every store on the browser (`wipeAllSnapshots`).
* Size guard: one snapshot above `SNAPSHOT_MAX_BYTES` (2 MB) is not stored (the page still works online); the total is capped at
  `SNAPSHOT_TOTAL_MAX_BYTES` (40 MB) and the OLDEST snapshots (by `savedAt`) are removed first.

#### Item pages: prefetch from the list

An item page opened offline needs its detail stored even if it was never opened. Two ways, passed as `opts.prefetch` on the LIST:
* `{ key, data }`: the list rows already carry everything the detail shows. Free, instant, exact. Use whenever possible (notifications do).
* `{ key, load: () => fetchDetail(id) }`: fetched in the background, `PREFETCH_CONCURRENCY` (3) at a time, at most `PREFETCH_CAP` (40) per list
  fetch (pass the newest first), skipped when the stored one is younger than 10 minutes. Costs requests and bandwidth after every list fetch,
  and items beyond the cap are only available offline after they were opened once online. Details older than the TTL refresh when the item is opened online.

The item page itself is just `useSnapshot(id ? snapKey("repairs.item", id) : null, () => fetchDetail(id!), { minRole })`.

### 3. Write with `queueApiCall`

```ts
const queueApiCall = useQueueApiCall();
const res = await queueApiCall({
  method: "PATCH",                                  // "POST" | "PUT" | "PATCH" | "DELETE"
  path: `/pos/repairs/${id}/status`,                // the Blink API path the server allows (see below)
  body: { status: "ready" },
  label: { key: "repairs.sync.status_ready", params: { name } },   // or a plain string; shown in the sync centre
  direct: () => updateRepairStatus(id, "ready"),    // what the page does TODAY online (its server action)
  optimistic: [{ key: snapKey("repairs.item", id), op: "merge", fields: { status: "ready" } },
               { key: "repairs.list*", at: "rows", op: "update", id, fields: { status: "ready" } }],
  invalidates: ["repairs."],                        // refetch these key prefixes once settled (default: the keys the patches touch)
  minRole: "admin_repair",                          // who may see the data the patches carry (default "owner")
});
// res.status: "done" (ran online, res.result = the action's answer) | "queued" (saved on this PC) | "failed" (res.error: the server said no)
```

Signatures: `queueApiCall(env: { db: PosLocalDb | null; online: boolean; staffId: string | null; syncNow?: () => void; now?: () => Date }, input: QueueApiCallInput): Promise<QueueApiCallResult>`
(pages use the hook `useQueueApiCall(): (input: QueueApiCallInput) => Promise<QueueApiCallResult>`), `opRef(opId, field): string`, `newTempId(): string`.

* Online, nothing related waiting, and `direct` given: `direct()` runs exactly as today. Success: the optimistic patches are written
  into the stored snapshots and `invalidates` refetch. The server saying no (`{ error }`) returns `failed` and queues nothing. Only a network
  failure (or `{ error, code: "network" }`) falls through to the queue. Your `direct` MUST return `{ error: string }` on failure.
* Offline, a network failure, an earlier call about the same resource still waiting (order is kept), or no `direct`: one `api.call` op is
  enqueued (`{ method, path, body }`, the label, the patches kept as `fx:<opId>`), and the engine sends it when online.
* After the server answers: applied -> the patches are baked into the stored snapshots, temp ids are swapped for the real ones,
  `invalidates` refetch; refused -> the change disappears from the page (patches only count while the op waits), the keys refetch,
  and the call shows in the sync centre with the label, the server's reason, **Try again** (re-queued under a new op id, with the
  patches) and **Dismiss**. Nothing to build for that: it is the existing sync centre queue (`sync.apiCall.*` strings, en/fr/ar).
* The server contract (built elsewhere): op kind `api.call`, payload `{ method, path: "/pos/...", body? }`; result `applied` with the endpoint's JSON,
  or `rejected` with `code` = the endpoint's own code | `http_<status>` | `api_call_not_allowed` | `dependency_failed`. Paths outside the
  server's allow-list come back `api_call_not_allowed` (e.g. the notifications endpoints `/notifications/...` are not under `/pos/`: ask the
  server owner to allow them).
* Always send ids and values in the body that make the call idempotent-safe on retry (the op id already dedupes the same op).

#### Optimistic patches (`SnapPatch`) are DATA, not functions

They must survive a reload while the call waits, and are applied when a snapshot is READ, on top of the server's stored value (so a
fresh fetch never loses them and a refused call just stops being applied). Ops (all take `key` = a snapshot key or a prefix ending in `*`,
and `at` = dot path to the array/object inside the data, "" = root):

| op | fields | effect |
|---|---|---|
| `set` | `value` | replace the value at `at` |
| `merge` | `fields` | shallow-merge into the object at `at` |
| `append` / `prepend` | `row`, `idField?` (default `id`) | add a row to the array at `at` (once per id) |
| `update` | `id`, `fields`, `idField?` | merge fields into the row with that id |
| `remove` | `id`, `idField?` | remove the row |
| `updateAll` | `where?`, `fields` | merge fields into every row whose fields equal `where` |
| `inc` | `field`, `by`, `min?` | add to a counter of the object at `at` (e.g. `unread`) |

A patch whose target is missing is skipped. Prefer patches that the server's answer would make true; the refetch corrects the rest.

#### Records created offline: temp ids and `opRef`

```ts
const tmp = newTempId();                                         // "tmp_<uuid>"
const created = await queueApiCall({ method: "POST", path: "/pos/repairs", body, label,
  optimistic: [{ key: "repairs.list*", at: "rows", op: "append", row: { id: tmp, ...fields } },
               { key: snapKey("repairs.item", tmp), op: "set", value: { id: tmp, ...fields } }],
  tempIds: { [tmp]: "id" } });                                    // temp id -> field of the server's result that holds the real id
if (created.status === "queued") {
  // a follow-up call to the new record, queued behind it:
  await queueApiCall({ method: "PATCH", path: `/pos/repairs/${created.ref("id")}`, body: {...}, label });
}
```
`created.ref("id")` is `opRef(opId, "id")` = the token `{{op:<op_id>:id}}` when queued (the server substitutes it; allowed in `path` and in any string
of `body`), or the real id when the call ran online. After the create is applied, the real id replaces the temp id in every stored
snapshot (data and keys such as `repairs.item.tmp_...`) and in the waiting calls that mention it. Navigating to a temp-id URL works offline (item key exists);
the URL is not rewritten.

### 4. Money, stock and other existing offline kinds

Do NOT use `api.call` for what already has a dedicated offline operation (sales, customers, expenses, income, products, suppliers, purchases):
those pages already work. `api.call` is for everything else.

### 5. i18n: one file per area, never the shared JSON

Add your keys to `src/locales/{en,fr,ar}/area-<area>.json` (`reports`, `settings`, `stores`, `services`, `repairs`; the files exist, empty,
and are already merged by `src/locales/areas.ts` into i18n). All three languages, same keys (a test checks the three files stay in step).
Keys are flat and dotted, under your own prefix. Foundation strings (saved note, not-saved, needs-internet, sync centre) already exist in
`offline.json` / `sync.json`: reuse them, do not edit those files.

### 6. Register the shell in your area file

`src/lib/offline/thin/<area>.ts` exports `{ list: string[]; items: { test: RegExp; key: string }[]; warm: string[]; siblings?: string[] }`:
* `list`: exact paths (`"/repairs"`, `"/repairs/new"`).
* `items`: `{ test: /^\/repairs\/[^/]+$/, key: "/repairs/[id]" }` (one shared shell per pattern; documents only, never RSC payloads).
* `warm`: paths fetched once per session after the first sync, so the shell is cached before the internet goes; `shell` stands for any id (`"/repairs/shell"`).
* `siblings`: segment names of static pages next to your item page that are NOT thin yet (`["export"]`) so they never match the item pattern.
  `new`, `import`, `export`, `statement`, ... are already covered.

Register a route ONLY when its page is really thin (step 1). The aggregator `thin-pages.ts` needs no edit. Warming runs in the background, after the
browser is idle, 3 shells at a time (`WARM_CONCURRENCY`), so ~60 shells do not block the till.

### 7. Role gate

Wrap the client content in `<OfflineRoleGate>` (the middleware does not run for a cached shell opened offline). With no props it allows exactly the roles
the middleware allows for the current URL (`rolesForPath`); override with `allow="admin"` or `allow={["owner","manager"]}`. Not allowed -> `router.replace("/pos")`
and nothing renders, like the server gate. It uses the effective role, so a cashier who unlocked the till offline gets the cashier's access on a shell cached for the owner.
Check the page's role in `src/middleware.ts` / `roles.ts` and use a `minRole` for its snapshots that is no looser.

### 8. Things that can never work offline

Sign-in, Blink Cash pay, Flexy top-up, AI features, backup, account deletion: still make the page thin and register its shell, so it opens, then wrap the
section in `<NeedsInternet>` (`src/components/offline/needs-internet.tsx`): online it renders the children, offline it explains in plain words (pass your own
`title` / `body` translations, or use the default). A single control inside an otherwise offline page uses `<OnlineOnly>` (the small note) instead.
Register each such control in `src/lib/offline/online-only/<area>.ts` (the arrays are aggregated into `ONLINE_ONLY_CONTROLS`; ids must be unique;
`component` is the `.tsx` that wraps it; reasons include `payment`, `ai`, `account`).

### 9. Tests

Vitest runs in node (no DOM): test the logic, not the hooks. Put `import "fake-indexeddb/auto";` first and use `new PosLocalDb("name-" + n)`.
* Pure builders for your calls (`invoiceBody`, `markReadCall` style) in a `src/lib/offline/<thing>.ts`: assert the exact `{ method, path, body }`, the label key and the patches.
* Drive `queueApiCall({ db, online: false, staffId: null }, input)` and assert `db.outbox` (payload, label, needs) and that
  `readSnapshotView(db, key, role)` shows the patched value; then `new SyncEngine(db, fakeTransport).syncOnce()` with an applied / rejected answer
  and assert baked / undone (see `src/lib/offline/__tests__/api-call.test.ts`, `reference-conversions.test.ts`).
* A snapshot's `minRole`: assert `readSnapshotView(db, key, "cashier")` is `null` for an owner-only key and that `scrubSnapshots(db, "cashier")` deletes it.
* i18n: your three `area-<area>.json` files have the same keys. Thin registration: `shellKeyOf(path)` returns your key (`thin-areas.test.ts` style).
* Run: `npx vitest run`, `npx tsc --noEmit`, `npx eslint src`, `npm run build` then `rm -rf .next` (disk is tight).

### 10. Check it in a browser (stop the server)

1. `npm run dev` (or `npm run build && npm start`), sign in online, open the page once (a snapshot is saved; the shell is cached after the first sync: wait for the sync pill to say Synced; for item pages open the list first).
2. Stop the Next server (or tick "Offline" in DevTools > Network, which also covers the service worker; stopping the server is the stricter test).
3. Reload the page: it must open (shell from the service worker), show the stored data and the "Showing what was saved on this PC" line.
4. Make a change: it appears at once; the sync pill shows it waiting; `/settings/sync` lists it with your label.
5. Unlock as a cashier (offline PIN) and open an owner-only page: you must be sent to `/pos`; DevTools > Application > IndexedDB > `blink-pos:<store>` > `snapshots` must no longer hold owner-only keys.
6. Start the server again: the change is sent, the page refreshes, the queue empties. To test a refusal, make the server answer 4xx: the sync centre shows the reason with Try again / Dismiss and the page reverts.

### Files an area agent must NOT edit

`src/lib/offline/{snapshots,snapshot-types,api-call,roles,db,engine,effects,outbox,thin-pages,warm-shells,online-only-controls,session}.ts`,
`src/hooks/{use-snapshot,use-queue-api-call}.ts`, `src/components/offline/*`, `src/components/sync/*`, `src/context/sync-context.tsx`,
`src/lib/i18n.ts`, `src/locales/areas.ts`, `src/locales/*/{offline,sync,common,settings,...}.json` (the existing shared JSON), `src/middleware.ts`,
`src/lib/offline/thin/{core,types}.ts`, `src/lib/offline/online-only/core.ts`, other areas' files. If you need a new patch op, a new role group or a
foundation fix, stop and report it instead of editing. You own: your pages, your components and hooks, your `thin/<area>.ts`, `online-only/<area>.ts`,
`src/locales/{en,fr,ar}/area-<area>.json`, your new `src/lib/offline/<thing>.ts` builders and their tests.

## Worked example 1: `/settings/invoice` (a settings form)

| File | Role |
|---|---|
| `src/app/settings/invoice/page.tsx` | thin page: session check + `AuthGuard` + `MainLayout` + `OfflineRoleGate` + client |
| `src/components/settings/invoice/invoice-settings-client.tsx` | `useSnapshot("settings.invoice", ensureOk(await getCompanyProfile()).profile, { minRole: "admin_repair" })`, `SavedDataNote`, loading / `NotSavedYet` |
| `src/components/settings/invoice/invoice-settings-form.tsx` | form (react-hook-form + zod, unchanged); `reset()` when the snapshot changes and the form is clean; submit -> `queueApiCall({ PUT /pos/settings, direct: upsertCompanyProfile, optimistic: invoicePatch })`; toast "Saved on this PC" when queued |
| `src/lib/offline/invoice-profile.ts` | `INVOICE_SNAP_KEY`, `invoiceBody(values)`, `invoicePatch(values)` (pure, tested) |
| `src/lib/offline/thin/settings.ts` | `list: ["/settings/invoice", ...]`, `warm: ["/settings/invoice", ...]` |
| `src/locales/*/area-settings.json` | `settings.invoice.sync_label`, `settings.invoice.savedOffline`, `settings.invoice.savedOfflineDescription` |
| `src/lib/offline/__tests__/reference-conversions.test.ts` | body, optimistic patch, queued PUT |

## Worked example 2: `/notifications` and `/notifications/[id]`

| File | Role |
|---|---|
| `src/app/notifications/page.tsx`, `src/app/notifications/[id]/page.tsx` | thin pages (the item page ignores `params`) |
| `src/components/notifications/notifications-page-client.tsx` | page 1 from `useSnapshot("notifications.list", ensureOk(await listNotificationPage(1)), { minRole: "admin", prefetch })`; the prefetch stores every row as `notifications.item.<id>` (`{ key, data }`, no extra request); "load more" is online only and kept in component state |
| `src/components/notifications/notification-detail-page.tsx` | `useRouteId("/notifications")` + `useSnapshot(notificationKey(id), ...)`, renders the existing `NotificationDetail` |
| `src/components/notifications/notification-detail.tsx` | opening an unread notification calls `markRead(id)`; product names (`listPricingProducts`) are online-only and fail quietly |
| `src/lib/offline/notification-reads.ts`, `src/hooks/use-notification-reads.ts` | `markReadCall(id)` = `PATCH /notifications/<id>/read`, `markAllReadCall()` = `PATCH /notifications/read-all`, with their patches (`update` + `inc` + `merge`); `direct` = the existing `markNotificationRead` / `markAllNotificationsRead` actions |
| `src/lib/offline/thin/settings.ts` | `list: ["/notifications"]`, `items: [{ test: /^\/notifications\/[^/]+$/, key: "/notifications/[id]" }]`, `warm: [..., "/notifications/shell"]` |

Caveat: the notifications API is the Blink app's `/notifications/...`, outside `/pos/`. Online it works exactly as before (the direct server
action). Offline the queued `PATCH` is only accepted if the server's `api.call` allow-list includes these two paths; otherwise it comes back
`api_call_not_allowed` and the sync centre offers Dismiss (the notification is still shown read locally until the next refetch).
