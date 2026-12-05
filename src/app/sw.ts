import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { CacheFirst, ExpirationPlugin, NetworkFirst, NetworkOnly, Serwist, StaleWhileRevalidate } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const DAY = 24 * 60 * 60;

/**
 * Thin pages: their server-rendered HTML holds no shop data (they read the local database), so the
 * shell may be cached and served with no internet. ONLY add a path here once its page is thin.
 */
const THIN_PAGES = new Set(["/pos", "/lock"]);

/** Document, RSC payload and RSC prefetch are different answers for the same path. */
const shellKind = (request: Request) =>
  request.headers.get("RSC") === "1" ? (request.headers.get("Next-Router-Prefetch") === "1" ? "?__prefetch" : "?__rsc") : "";

const shellStrategy = new NetworkFirst({
  cacheName: "page-shells",
  // A till on a dead Wi-Fi must not hang: after 4 s, use the cached shell.
  networkTimeoutSeconds: 4,
  plugins: [
    {
      cacheKeyWillBeUsed: async ({ request }) => {
        const url = new URL(request.url);
        return url.origin + url.pathname + shellKind(request);
      },
      // Never keep a redirect (sign-in, lock) or an error as the shell.
      cacheWillUpdate: async ({ response }) => (response.status === 200 && !response.redirected ? response : null),
    },
  ],
});

/**
 * Only static, user-independent files and the thin page shells above are cached. Other pages, RSC
 * payloads, /api/* and /sync-api/* are server-rendered or authenticated and must always come from the network.
 */
const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    { matcher: ({ url, sameOrigin, request }) => sameOrigin && request.method === "GET" && THIN_PAGES.has(url.pathname), handler: shellStrategy },
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/_next/static/"),
      handler: new CacheFirst({ cacheName: "next-static" }),
    },
    {
      matcher: ({ url, request, sameOrigin }) =>
        sameOrigin &&
        (url.pathname.startsWith("/_next/image") || request.destination === "image" || request.destination === "font" || request.destination === "audio"),
      handler: new StaleWhileRevalidate({
        cacheName: "static-assets",
        plugins: [new ExpirationPlugin({ maxEntries: 300, maxAgeSeconds: 30 * DAY })],
      }),
    },
    { matcher: () => true, handler: new NetworkOnly() },
  ],
  fallbacks: {
    entries: [{ url: "/offline.html", matcher: ({ request }) => request.destination === "document" }],
  },
});

serwist.addEventListeners();
