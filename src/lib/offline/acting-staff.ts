import type { AuthUser, LegacyRole, StaffRole } from "@/lib/blink/types/core";

/**
 * The staff member who unlocked this till WITHOUT internet. The server session still says whoever was
 * unlocked before the connection dropped; this is applied on top until the till re-authenticates online.
 * It can also say "the owner unlocked offline" (with the owner till PIN, `owner_pin_verifier`): see `Acting`.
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
/** An owner session has the legacy role ADMIN (same as `toLegacyRole("owner")` in session.ts, which is server code). */
const LEGACY: Record<StaffRole, LegacyRole> = { manager: "ADMIN", cashier: "CASHIER", repair: "PHONE_REPAIR" };

/** Who unlocked this till without internet: a staff member, or the owner (with the owner till PIN). */
export type Acting = { kind: "staff"; staff: ActingStaff } | { kind: "owner" };

/**
 * Reads the marker for this store. Backward compatible: the markers written before the owner could unlock
 * offline are `{ storeId, staff }` with no `owner` flag and read as staff.
 */
export function readActing(storeId: string | null | undefined): Acting | null {
  try {
    if (!storeId || typeof localStorage === "undefined") return null;
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as { storeId?: string; staff?: ActingStaff; owner?: boolean } | null;
    if (!raw || raw.storeId !== storeId) return null;
    if (raw.owner === true) return { kind: "owner" };
    return raw.staff?.id ? { kind: "staff", staff: raw.staff } : null;
  } catch {
    return null;
  }
}

function store(value: unknown): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
    if (typeof window !== "undefined") window.dispatchEvent(new Event(ACTING_STAFF_EVENT));
  } catch {
    // Storage blocked: the offline switch cannot be remembered; the caller stays on the PIN screen.
  }
}

export function writeActingStaff(storeId: string, staff: ActingStaff): void {
  store({ storeId, staff });
}

/** The owner unlocked the till offline with the owner till PIN. */
export function writeActingOwner(storeId: string): void {
  store({ storeId, owner: true });
}

export function clearActingStaff(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(KEY);
    if (typeof window !== "undefined") window.dispatchEvent(new Event(ACTING_STAFF_EVENT));
  } catch {
    // nothing to clear
  }
}

/**
 * The session as the screens should see it. Returns the same object when nothing changes.
 * Owner acting: a staff session becomes the owner view (no staff, so queued operations carry no staff id).
 */
export function applyActingStaff(user: AuthUser | null, acting: Acting | null): AuthUser | null {
  if (!user || !acting) return user;
  if (acting.kind === "owner") {
    if (!user.staff && user.posRole === "owner") return user;
    return { ...user, name: user.ownerName ?? user.name, posRole: "owner", role: "ADMIN", staff: null };
  }
  const staff = acting.staff;
  if (user.staff?.id === staff.id) return user;
  return { ...user, name: staff.name, posRole: staff.role, role: LEGACY[staff.role], staff };
}
