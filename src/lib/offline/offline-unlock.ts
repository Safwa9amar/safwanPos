/**
 * Who can unlock this till without internet. Pure, so the lock screen and the "lock till" warning share one answer.
 * The owner can only if the server sent an owner till PIN verifier; staff only if they are active and have a verifier.
 */

/** The owner can unlock offline once the till has the owner till PIN verifier (missing on rows pulled earlier = no). */
export function ownerCanUnlockOffline(settings: { owner_pin_verifier?: string | null } | null | undefined): boolean {
  return !!settings?.owner_pin_verifier;
}

/**
 * Should "lock till" warn before locking while offline? Not when the person locking can get back in:
 * an owner till PIN exists (the owner can), or staff with a PIN exist here and the person locking is staff.
 */
export function offlineLockNeedsWarning(input: { ownerVerifier: boolean; staffWithVerifier: number; currentIsStaff: boolean }): boolean {
  if (input.ownerVerifier) return false;
  return !(input.staffWithVerifier > 0 && input.currentIsStaff);
}

export type OfflineOwnerState = "ready" | "needs_pin_set";

/** The owner button on the lock screen: offline it shows only when the owner till PIN is on this PC. */
export function offlineOwnerState(settings: { owner_pin_verifier?: string | null } | null | undefined): OfflineOwnerState {
  return ownerCanUnlockOffline(settings) ? "ready" : "needs_pin_set";
}
