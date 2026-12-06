import { SHELL_PREFIX_BYTES, shouldCacheShell } from "@/lib/blink/auth-state";
import { SHELL_WARM_PATHS } from "@/lib/offline/thin-pages";

/** How many shells are fetched at the same time. Small on purpose: ~60 shells must not compete with the till's own requests. */
export const WARM_CONCURRENCY = 3;

/** Wait for the browser to be idle (or a short timeout) before starting, so warming never delays the first paint of the till. */
function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    const ric = typeof window !== "undefined" ? (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback : undefined;
    if (ric) ric(() => resolve(), { timeout: 5_000 });
    else setTimeout(resolve, 1_500);
  });
}

/**
 * Fetches each thin page once while online, so the service worker has its shell cached. Returns how many
 * answered. Never throws: offline or signed out, the next session tries again.
 * Runs `concurrency` fetches at a time (default WARM_CONCURRENCY) so a long list (about 60 shells) does not
 * block the till; pass `idle: true` (the app does) to also wait for an idle moment first.
 */
export async function warmShells(
  fetcher: typeof fetch = fetch,
  paths: string[] = SHELL_WARM_PATHS,
  opts: { concurrency?: number; idle?: boolean } = {}
): Promise<number> {
  if (opts.idle) await whenIdle();
  let ok = 0;
  let next = 0;
  const worker = async () => {
    while (next < paths.length) {
      const path = paths[next++];
      try {
        const res = await fetcher(path, { credentials: "same-origin", headers: { Accept: "text/html" } });
        // A shell is stored (by the service worker) only when it was rendered for a signed-in user: count the same.
        if (res.ok && shouldCacheShell((await res.text()).slice(0, SHELL_PREFIX_BYTES))) ok++;
      } catch {
        // The service worker keeps what it already has.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? WARM_CONCURRENCY, paths.length || 1)) }, worker));
  return ok;
}
