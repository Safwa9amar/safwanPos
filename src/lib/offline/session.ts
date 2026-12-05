import { clearLastUser } from "@/lib/offline/last-user";
import { clearActingStaff } from "@/lib/offline/acting-staff";
import { setLocallyLocked } from "@/lib/offline/local-lock";

/**
 * Forgets what this PC remembers about whoever was signed in: the cached till pages (they carry the user's name
 * and role), the offline "acting staff" stand-in and the local lock flag. Call it on EVERY sign-out, on store
 * switching and right after a successful sign-in, so the next person never sees the previous one's leftovers.
 * Never throws.
 */
export async function clearLocalSession(): Promise<void> {
  setLocallyLocked(false);
  clearActingStaff();
  clearLastUser();
  try {
    if (typeof caches !== "undefined") await caches.delete("page-shells");
  } catch {
    // Cache storage blocked or missing: nothing cached to forget.
  }
}
