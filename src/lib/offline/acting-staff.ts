import type { AuthUser, LegacyRole, StaffRole } from "@/lib/blink/types/core";

/**
 * The staff member who unlocked this till WITHOUT internet. The server session still says whoever was
 * unlocked before the connection dropped; this is applied on top until the till re-authenticates online.
 * It only ever names staff: the owner cannot be reached offline (their PIN is not on this PC).
 */
export interface ActingStaff {
  id: string;
  name: string;
  role: StaffRole;
  /** The label shown instead of the role name. Missing on a till that last synced before permissions existed. */
  title?: string | null;
  /** The stored overrides as of the last sync (so an offline unlock gets the same access as online did). */
  permissions?: Record<string, boolean> | null;
}

const KEY = "blink-pos:acting-staff";
/** Fired on `window` when the acting staff changes, so the auth provider updates without a reload. */
export const ACTING_STAFF_EVENT = "blink-pos:acting-staff";
const LEGACY: Record<StaffRole, LegacyRole> = { manager: "ADMIN", cashier: "CASHIER", repair: "PHONE_REPAIR" };

export function readActingStaff(storeId: string | null | undefined): ActingStaff | null {
  try {
    if (!storeId || typeof localStorage === "undefined") return null;
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as { storeId?: string; staff?: ActingStaff } | null;
    return raw && raw.storeId === storeId && raw.staff?.id ? raw.staff : null;
  } catch {
    return null;
  }
}

export function writeActingStaff(storeId: string, staff: ActingStaff): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ storeId, staff }));
    if (typeof window !== "undefined") window.dispatchEvent(new Event(ACTING_STAFF_EVENT));
  } catch {
    // Storage blocked: the offline switch cannot be remembered; the caller stays on the PIN screen.
  }
}

export function clearActingStaff(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(KEY);
    if (typeof window !== "undefined") window.dispatchEvent(new Event(ACTING_STAFF_EVENT));
  } catch {
    // nothing to clear
  }
}

/** The session as the screens should see it. Returns the same object when nothing changes. */
export function applyActingStaff(user: AuthUser | null, acting: ActingStaff | null): AuthUser | null {
  if (!user || !acting || user.staff?.id === acting.id) return user;
  return { ...user, name: acting.name, posRole: acting.role, role: LEGACY[acting.role], staff: acting };
}
