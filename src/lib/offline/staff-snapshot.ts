import type { StaffMember } from "@/lib/blink/types/settings";

/** `/settings/users`: the snapshot key, and the storable shape of a staff row (a `Date` does not survive storage as a Date). */
export const STAFF_SNAP_KEY = "settings.users";

export type StoredStaff = Omit<StaffMember, "createdAt"> & { createdAt: string };

/** For storage: the date becomes an ISO string. No PIN or PIN check value is ever part of a staff row. */
export const staffToStored = (rows: readonly StaffMember[]): StoredStaff[] =>
  rows.map((r) => ({ id: r.id, name: r.name, role: r.role, isActive: r.isActive, createdAt: new Date(r.createdAt).toISOString(), title: r.title ?? null, permissions: r.permissions ?? null, lastUnlockAt: r.lastUnlockAt ?? null }));

/** For the table: the date is a `Date` again. A row whose date cannot be read keeps an invalid date out of the table (epoch). */
export const staffFromStored = (rows: readonly StoredStaff[]): StaffMember[] =>
  rows.map((r) => {
    const d = new Date(r.createdAt);
    return { id: r.id, name: r.name, role: r.role, isActive: r.isActive, createdAt: Number.isNaN(d.getTime()) ? new Date(0) : d, title: r.title ?? null, permissions: r.permissions ?? null, lastUnlockAt: r.lastUnlockAt ?? null };
  });
