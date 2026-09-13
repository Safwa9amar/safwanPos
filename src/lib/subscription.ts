import type { SubscriptionStatus } from "@prisma/client";

/**
 * Whether a subscription entitles a shop to use the app right now.
 *
 * Kept in its own module, free of Prisma and of the validated environment, so
 * that it can be unit-tested and, if needed, used from the edge middleware.
 *
 * The middleware applies the same rule independently. If the two ever
 * disagree, one of them is a hole — so they are written to match deliberately.
 */
export function isSubscriptionActive(
  status: SubscriptionStatus,
  trialEndsAt: Date | null
): boolean {
  if (status === "INACTIVE" || status === "CANCELED") return false;
  if (status === "TRIAL" && trialEndsAt && new Date() > trialEndsAt) return false;
  return true;
}
