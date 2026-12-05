/**
 * Thin pages: their server-rendered HTML holds no shop data (they read the local database), so the
 * service worker may cache their shell and serve it with no internet.
 *
 * ONLY add a route here once its page is thin: it must render nothing of the shop on the server, and an
 * item page (`/x/<id>`) must read its id with `useRouteId` (`usePathname`), never from the page's params,
 * because one cached shell answers every id.
 *
 * Adding a route later (e.g. suppliers in Stage 3): put the exact path in LIST_PAGES, or a pattern + key in
 * ITEM_PAGES, and add the path to SHELL_WARM_PATHS ("shell" stands for any id).
 */
const LIST_PAGES = new Set(["/pos", "/lock", "/customers", "/debts", "/expenses", "/income", "/inventory", "/inventory/categories", "/packs", "/suppliers", "/suppliers/new-purchase-order", "/purchases"]);
const ITEM_PAGES: { test: RegExp; key: string }[] = [
  { test: /^\/customers\/[^/]+$/, key: "/customers/[id]" },
  { test: /^\/customers\/[^/]+\/statement$/, key: "/customers/[id]/statement" },
  { test: /^\/suppliers\/[^/]+$/, key: "/suppliers/[id]" },
];
/**
 * Static pages that sit next to an item page (`/suppliers/new-purchase-order` beside `/suppliers/<id>`): they
 * are NOT an item, so the item pattern must not match them (a page cached under the wrong key would show the
 * wrong screen offline). Matched on the segment after the section name, whatever the section.
 */
export const STATIC_SIBLINGS: ReadonlySet<string> = new Set(["new", "import", "export", "new-purchase-order", "purchases", "categories", "statement"]);
const itemSegment = (path: string) => path.split("/")[2] ?? "";

const clean = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname);

/** The key one page's shell is cached under; null = not a thin page (always the network). */
export function shellKeyOf(pathname: string): string | null {
  const path = clean(pathname);
  if (LIST_PAGES.has(path)) return path;
  if (STATIC_SIBLINGS.has(itemSegment(path))) return null;
  return ITEM_PAGES.find((p) => p.test.test(path))?.key ?? null;
}

/**
 * Does the service worker cache this request? `kind` is "" for the document, "?__rsc" / "?__prefetch" for
 * client-side navigation payloads. An item page is cached as a DOCUMENT only: its RSC payload names the
 * route params of the customer it was fetched for, so it must never answer another id. Offline, Next
 * falls back to a normal page load for the failed payload request, and that one is served from the shell.
 */
export function shellCacheable(pathname: string, kind: string): boolean {
  const key = shellKeyOf(pathname);
  if (key === null) return false;
  // Documents only: a navigation payload (RSC) carries the auth state and is never cached (hotfix auth-api-unreachable).
  return kind === "";
}

/** Fetched once per session, online, so each shell is in the cache before the internet goes. "shell" stands for any id. */
export const SHELL_WARM_PATHS = ["/pos", "/customers", "/customers/shell", "/customers/shell/statement", "/debts", "/expenses", "/income", "/inventory", "/inventory/categories", "/packs", "/suppliers", "/suppliers/shell", "/suppliers/new-purchase-order", "/purchases"];
