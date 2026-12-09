/**
 * The `code` a server action returns next to `{ error }` for a failed Blink call. The offline layer reads it (`ensureOk`, `queueApiCall`):
 * `"network"` means Blink itself could not be reached (the user's browser may well have internet), so a read falls back to the saved copy
 * and a write is queued instead of reported as refused. Otherwise it is the API's own code.
 *
 * "Reached" is judged like `blinkFetch` reports it: status 0 (fetch threw: undici's "fetch failed", a timeout, a refused connection) or a
 * gateway answer (502 / 503 / 504: the proxy is up, Blink behind it is not). Duck-typed so it needs no server-only import.
 */
export function codeOf(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const e = error as { name?: string; status?: unknown; code?: unknown };
  if (e.name !== "BlinkApiError") return undefined;
  if (typeof e.code === "string" && e.code) return e.code;
  return e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504 ? "network" : undefined;
}

/**
 * A generic, server-text-free message for a failed Blink call, picked by the API `code` / HTTP status (server actions have no UI
 * language, so the real text is chosen by the screen from `code`; this is only the neutral fallback that is safe to show).
 */
export function genericErrorMessage(error: unknown, fallback: string): string {
  const code = codeOf(error);
  if (code === "network") return "Couldn't reach Blink. Check your connection and try again.";
  if (!error || typeof error !== "object") return fallback;
  const status = (error as { status?: unknown }).status;
  if (status === 401 || status === 403) return "You don't have access to this.";
  if (status === 404) return "Not found.";
  if (status === 409) return "This changed elsewhere. Reload and try again.";
  if (status === 429) return "Too many attempts. Try again later.";
  return fallback;
}
