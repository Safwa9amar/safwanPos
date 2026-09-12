import { getSession } from "@/lib/auth";

/**
 * Gets the signed-in user's own id, or `null` when not signed in.
 *
 * @deprecated Prefer `getSession` / `requireTenantId` from `@/lib/auth`.
 * This returns the *individual's* id, which is the wrong key to scope data on:
 * a cashier created by a shop owner has their own id but must read the owner's
 * products, sales and customers. Use `requireTenantId()` for `where` clauses
 * and reserve this for "who performed this action" audit fields.
 */
export async function getUserIdFromRequest(): Promise<string | null> {
  return (await getSession())?.id ?? null;
}
