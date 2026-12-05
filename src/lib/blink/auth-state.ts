import type { AuthUser } from "@/lib/blink/types/core";

/**
 * Why the server could not give the page a user.
 *  - `signed_out`: no (valid) session, or the API said 401/403. Go to the login screen.
 *  - `unreachable`: the session cookie is fine but the API could not answer (network error, timeout, 5xx).
 *    The till must keep working from this PC's local data.
 */
export type AuthReason = "signed_out" | "unreachable";

/** What the root layout hands to the client. */
export type AuthState = { user: AuthUser } | { user: null; reason: AuthReason; storeId: string | null };

/** `<html data-auth>` values; the service worker reads them to decide whether a shell may be cached. */
export type AuthMarker = "ok" | "unreachable" | "signed-out";

export function authMarker(state: AuthState): AuthMarker {
  if (state.user) return "ok";
  return state.reason === "unreachable" ? "unreachable" : "signed-out";
}

/**
 * Maps a failed `GET /pos/me` to a reason. A 401/403 (or the redirect `blinkFetch` throws for 401/423) means the
 * session is gone; everything else (network error status 0, timeout, 5xx, odd responses) means the API is unavailable.
 */
export function reasonFromApiFailure(error: unknown): AuthReason {
  const e = error as { status?: unknown; digest?: unknown } | null;
  if (e && typeof e.digest === "string" && e.digest.startsWith("NEXT_REDIRECT")) return "signed_out";
  const status = typeof e?.status === "number" ? e.status : 0;
  return status === 401 || status === 403 ? "signed_out" : "unreachable";
}

export type EffectiveAuth =
  | { user: AuthUser; source: "server" | "snapshot" }
  | { user: null; status: "restoring" | "unreachable" | "signed_out" };

/**
 * The user the screens should see. The server's user wins. When the API was unreachable the last-known user is
 * used, but only when it belongs to the store of the session cookie (the local database is per store).
 * `snapshot === undefined` means "not read from localStorage yet".
 */
export function chooseEffectiveUser(input: {
  serverUser: AuthUser | null;
  reason: AuthReason | null;
  snapshot: AuthUser | null | undefined;
  storeId: string | null;
}): EffectiveAuth {
  const { serverUser, reason, snapshot, storeId } = input;
  if (serverUser) return { user: serverUser, source: "server" };
  if (reason !== "unreachable") return { user: null, status: "signed_out" };
  if (snapshot === undefined) return { user: null, status: "restoring" };
  if (snapshot && storeId && snapshot.storeId === storeId) return { user: snapshot, source: "snapshot" };
  return { user: null, status: "unreachable" };
}

/** Bytes of a document the service worker inspects for the marker (the `<html>` tag is one of the first). */
export const SHELL_PREFIX_BYTES = 8192;

/** A shell is cached only when the server rendered it with a signed-in user. */
export function shouldCacheShell(bodyPrefix: string): boolean {
  return bodyPrefix.includes('data-auth="ok"');
}

const staffIdOf = (u: AuthUser | null | undefined) => u?.staff?.id ?? null;

/**
 * While offline, the page can be a cached shell: its embedded user is whoever was signed in when the shell was
 * cached, which may be a higher role than the one now on the till. When the last-known user of the same store is a
 * different person (staff id differs), that record wins; otherwise the shell's user stands.
 */
export function preferLocalUser(input: { serverUser: AuthUser | null; snapshot: AuthUser | null | undefined; offline: boolean }): AuthUser | null {
  const { serverUser, snapshot, offline } = input;
  if (!serverUser || !offline || !snapshot) return serverUser;
  if (snapshot.storeId === serverUser.storeId && staffIdOf(snapshot) !== staffIdOf(serverUser)) return snapshot;
  return serverUser;
}

/** The last-known-user snapshot is written from a live server answer, never from a (possibly stale) shell seen offline. */
export function shouldWriteLastUser(input: { offline: boolean; snapshot: AuthUser | null | undefined }): boolean {
  return !input.offline || !input.snapshot;
}
