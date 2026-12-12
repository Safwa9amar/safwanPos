import type { Acting } from "@/lib/offline/acting-staff";

/**
 * After an offline unlock the server session still belongs to whoever was unlocked before.
 * Once the server is reachable, the till must show the PIN screen so the server mints the right session
 * (online requests would otherwise run with the previous person's rights).
 * Staff acting: the session must be that staff member. Owner acting: the session must be the owner's
 * (no staff id); if it already is, there is nothing to re-authenticate.
 */
export function mustReauthenticate(input: { connectivity: "unknown" | "online" | "offline"; sessionStaffId: string | null; acting: Acting | null }): boolean {
  if (input.connectivity !== "online" || !input.acting) return false;
  if (input.acting.kind === "owner") return input.sessionStaffId !== null;
  return input.acting.staff.id !== input.sessionStaffId;
}
