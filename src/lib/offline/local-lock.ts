/**
 * "This till is on the PIN screen", remembered on the PC itself. The server (`pos_sessions.locked_at`)
 * and the `pos_lock` cookie enforce the lock online; this flag covers the case they cannot: a till
 * page served from the cache with no internet. Not a security boundary on its own.
 */
const KEY = "blink-pos:locked";

export function isLocallyLocked(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setLocallyLocked(locked: boolean): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (locked) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the server-side lock still applies online.
  }
}
