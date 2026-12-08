import { SHELL_PREFIX_BYTES, shouldCacheShell } from "@/lib/blink/auth-state";
import { whenIdle } from "@/lib/offline/idle";
import { roleMayOpen, type Actor } from "@/lib/offline/roles";
import { SHELL_WARM_PATHS } from "@/lib/offline/thin-pages";

/** How many shells are fetched at the same time. Small on purpose: ~60 shells must not compete with the till's own requests. */
export const WARM_CONCURRENCY = 3;

/**
 * Fetches each thin page once while online, so the service worker has its shell cached. Returns how many
 * answered. Never throws: offline or signed out, the next session tries again.
 * Runs `concurrency` fetches at a time (default WARM_CONCURRENCY) so a long list (about 60 shells) does not
 * block the till; pass `idle: true` (the app does) to also wait for an idle moment first.
 * `role` = the acting role: paths it may not open are NOT fetched (the middleware would answer a redirect to /pos, ~40 wasted page
 * renders for a cashier). A response that was redirected is never counted (the service worker does not store it either: its body is
 * some other page, not the shell of the path). `shouldContinue` returning false stops the warm-up (offline, signed out, role changed).
 */
export async function warmShells(
  fetcher: typeof fetch = fetch,
  paths: string[] = SHELL_WARM_PATHS,
  opts: { concurrency?: number; idle?: boolean; role?: Actor; shouldContinue?: () => boolean } = {}
): Promise<number> {
  if (opts.idle) await whenIdle();
  const todo = opts.role === undefined ? paths : paths.filter((p) => roleMayOpen(opts.role, p));
  let ok = 0;
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      if (opts.shouldContinue && !opts.shouldContinue()) return;
      const path = todo[next++];
      try {
        const res = await fetcher(path, { credentials: "same-origin", headers: { Accept: "text/html" } });
        // A shell is stored (by the service worker) only when it was rendered for a signed-in user and was not redirected: count the same.
        if (res.ok && !res.redirected && shouldCacheShell((await res.text()).slice(0, SHELL_PREFIX_BYTES))) ok++;
      } catch {
        // The service worker keeps what it already has.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? WARM_CONCURRENCY, todo.length || 1)) }, worker));
  return ok;
}
