import type { ActingStaff } from "@/lib/offline/acting-staff";

/**
 * After an offline staff switch the server session still belongs to whoever was unlocked before.
 * Once the server is reachable, the till must show the PIN screen so the server mints the right session
 * (online requests would otherwise run with the previous person's rights).
 */
export function mustReauthenticate(input: { connectivity: "unknown" | "online" | "offline"; sessionStaffId: string | null; acting: ActingStaff | null }): boolean {
  return input.connectivity === "online" && !!input.acting && input.acting.id !== input.sessionStaffId;
}
