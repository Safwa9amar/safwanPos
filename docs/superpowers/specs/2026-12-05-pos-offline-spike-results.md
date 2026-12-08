# Blink POS offline — app-shell spike results (2026-12-05)

**Verdict: GO**, with one rule for detail pages (below).

Setup: production build (`next build` + `next start`, Next 15.5.9, @serwist/next 9, Chrome on macOS), signed in, service
worker in control. "Offline" = the POS web server stopped, so every navigation and RSC request fails at the network.
For the spike only, `sw.ts` cached `/offline-lab*` with NetworkFirst, keyed by path + request kind (document / RSC /
RSC prefetch), and answered a failed detail-page document request with any cached detail document. That code was not
committed; stage 0 ships with no page caching.

| # | Experiment | Result |
|---|---|---|
| 1 | Cold load, offline, of a list page opened online before (`/offline-lab`) | **Pass.** Renders from the cache. |
| 2 | Offline click on a `<Link>` to a detail page only prefetched online (`/offline-lab/b2`) | **Pass with a hard navigation.** The full RSC request fails, Next falls back to a document navigation, the service worker serves the cached shell. Not a soft navigation: in-memory React state of the previous page is lost. |
| 3 | Cold load, offline, of a detail page opened online before (`/offline-lab/a1`) | **Pass.** |
| 4 | Cold load, offline, of a detail page never opened (`/offline-lab/never-visited`), served the cached `a1` shell | **Pass only with the rule below.** `useParams()` returned `a1` (the id baked into the cached HTML). `usePathname()` and `window.location` returned `never-visited`. |
| 5 | New deployment while data is on the device | **Pass.** Across four rebuild + restart cycles the new service worker took control and the `blink-pos:<store>` IndexedDB database, with its queue, was untouched. |

## Rules for stage 1

1. **A detail page that must open offline never reads its id with `useParams()`.** It reads it from `usePathname()`
   (one helper, e.g. `useRouteId()`), because offline it may be rendered from another item's cached shell.
2. **Cache key = path + request kind** (document, `RSC: 1`, `Next-Router-Prefetch: 1`), ignoring the `_rsc` query value.
3. **One cached shell per route pattern** is enough for detail pages; the service worker needs a per-route rule
   ("any `/customers/<id>` document → the cached customers detail shell"). The shell must be cached once while online
   (open any one item, or have the service worker fetch one at install).
4. **Offline navigations to dynamic routes are hard navigations.** Anything that must survive a page change offline
   (the cart, a half-filled form) has to live in the local database or `localStorage`, not only in React state. The till
   cart already persists.
5. Only pages converted to "thin" (no shop data in the server-rendered HTML) may be cached; everything else stays
   network-only, as shipped in stage 0.

## Also observed in the end-to-end check (same session)

- 9 test records sent, 5 of them queued while the server was down; all arrived once. Replaying a push returned
  `duplicate: true` for every record.
- The queue survived stopping both servers and a session whose access token had become invalid; after the cookie was
  refreshed through the refresh token (new `pos_session_refresh` function, against the real database) the queue flushed.
- An access token the server rejects but that is not yet expired by its own clock sends every page into a redirect
  loop (`/login` ⇄ `/pos`, blank page). Existing behaviour, only reachable when the server's token secret changes; noted
  for the backlog.
