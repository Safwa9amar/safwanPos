import { SHELL_PREFIX_BYTES, shouldCacheShell } from "@/lib/blink/auth-state";
import { SHELL_WARM_PATHS } from "@/lib/offline/thin-pages";

/**
 * Fetches each thin page once while online, so the service worker has its shell cached. Returns how many
 * answered. Never throws: offline or signed out, the next session tries again.
 */
export async function warmShells(fetcher: typeof fetch = fetch, paths: string[] = SHELL_WARM_PATHS): Promise<number> {
  let ok = 0;
  for (const path of paths) {
    try {
      const res = await fetcher(path, { credentials: "same-origin", headers: { Accept: "text/html" } });
      // A shell is stored (by the service worker) only when it was rendered for a signed-in user: count the same.
      if (res.ok && shouldCacheShell((await res.text()).slice(0, SHELL_PREFIX_BYTES))) ok++;
    } catch {
      // The service worker keeps what it already has.
    }
  }
  return ok;
}
