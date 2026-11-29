import type { ApiRiderLookup, ApiStoreDriver } from "@/lib/blink/types/riders";

/** Local digits (no country code, no leading 0): "0555 44 33 22" -> "555443322" (max 9). Same rule as the Blink app. */
export function localPhoneDigits(input: string): string {
  let d = input.replace(/\D/g, "");
  if (d.startsWith("00213")) d = d.slice(5);
  else if (d.startsWith("213")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return d.slice(0, 9);
}

/** A full 9-digit Algerian number (the server looks riders up by their last 9 digits). */
export const isFullLocalPhone = (input: string) => localPhoneDigits(input).length === 9;

/** "+213555443322" for the API. */
export const toIntlPhone = (input: string) => `+213${localPhoneDigits(input)}`;

/** "+213 555 44 33 22" for display; anything that is not a full number is shown as typed. */
export function formatDzPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const d = localPhoneDigits(phone);
  if (d.length !== 9) return phone;
  return `+213 ${d.slice(0, 3)} ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)}`;
}

/** What a driver's badge says, in the app's order: invited, on a delivery, active, else offline. */
export type DriverBadge = "invited" | "on_delivery" | "active" | "offline";

export function driverBadge(d: Pick<ApiStoreDriver, "status" | "on_delivery">): DriverBadge {
  if (d.status === "invited") return "invited";
  if (d.status !== "active") return "offline";
  return d.on_delivery ? "on_delivery" : "active";
}

export interface DriverGroups {
  /** Blink riders on the team (accepted the invitation). */
  blink: ApiStoreDriver[];
  /** Invitations still waiting for the rider's answer. */
  invited: ApiStoreDriver[];
  /** The store's own in-house drivers (no Blink app). */
  external: ApiStoreDriver[];
  activeCount: number;
}

/** Splits the store's drivers into the page's three lists (declined invitations are never returned by the server). */
export function groupDrivers(drivers: ApiStoreDriver[]): DriverGroups {
  const visible = drivers.filter((d) => d.status !== "declined");
  return {
    blink: visible.filter((d) => d.kind === "blink" && d.status !== "invited"),
    invited: visible.filter((d) => d.kind === "blink" && d.status === "invited"),
    external: visible.filter((d) => d.kind === "external"),
    activeCount: visible.filter((d) => d.status === "active").length,
  };
}

/** Name or phone search, like the app's list. */
export function driverMatches(d: Pick<ApiStoreDriver, "full_name" | "phone">, query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  if (d.full_name.toLowerCase().includes(q.toLowerCase())) return true;
  const digits = localPhoneDigits(q);
  return !!digits && !!d.phone && localPhoneDigits(d.phone).includes(digits);
}

/** The lookup result already on the team (active or invited)? */
export function isOnTeam(drivers: ApiStoreDriver[], rider: Pick<ApiRiderLookup, "id">): boolean {
  return drivers.some((d) => d.rider_user_id === rider.id && d.status !== "declined");
}
