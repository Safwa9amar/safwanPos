import { clearLastUser } from "@/lib/offline/last-user";
import { clearActingStaff } from "@/lib/offline/acting-staff";
import { setLocallyLocked } from "@/lib/offline/local-lock";
import { wipeAllSnapshots } from "@/lib/offline/snapshots";
import { warmShells } from "@/lib/offline/warm-shells";

/**
 * Forgets what this PC remembers about whoever was signed in: the stored page snapshots, the cached till pages (they carry the user's name
 * and role), the offline "acting staff" stand-in and the local lock flag. Call it on EVERY sign-out, on store
 * switching and right after a successful sign-in, so the next person never sees the previous one's leftovers.
 * Never throws.
 */
export async function clearLocalSession(): Promise<void> {
  setLocallyLocked(false);
  clearActingStaff();
  clearLastUser();
  // The stored page answers (snapshots) of every store on this browser: the next person must not read them.
  await wipeAllSnapshots();
  try {
    if (typeof caches !== "undefined") await caches.delete("page-shells");
  } catch {
    // Cache storage blocked or missing: nothing cached to forget.
  }
}

/**
 * After an ONLINE lock-screen unlock: the cached page shells embed the previous person's name and role, so an offline
 * reload could run as them. Drop them, then fetch fresh ones (in the background) for whoever is signed in now.
 * Not done offline: the dropped shells could not be fetched again and the till would not open on reload (offline,
 * the acting-staff record and the last-known user already take precedence over a stale shell). Never throws.
 */
export async function refreshShells(warm: () => Promise<unknown> = () => warmShells(undefined, undefined, { idle: true })): Promise<void> {
  try {
    if (typeof caches !== "undefined") await caches.delete("page-shells");
  } catch {
    // Cache storage blocked or missing: nothing to drop.
  }
  void warm().catch(() => undefined);
}
