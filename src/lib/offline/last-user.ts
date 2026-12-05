import type { AuthUser } from "@/lib/blink/types/core";

/** The last signed-in user the server gave this PC, so the till can open when Blink cannot be reached. */
const KEY = "blink-pos:last-user";

export function readLastUser(): AuthUser | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const u = JSON.parse(localStorage.getItem(KEY) ?? "null") as AuthUser | null;
    return u && u.id && u.storeId ? u : null;
  } catch {
    return null;
  }
}

export function writeLastUser(user: AuthUser): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(user));
  } catch {
    // Storage blocked: the till just cannot open while Blink is unreachable.
  }
}

export function clearLastUser(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
