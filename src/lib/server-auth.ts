import { getSession } from "@/lib/blink/session";

/**
 * Thin adapter kept so un-ported files compile. Prefer `getSession` /
 * `requireTenantId` from `@/lib/blink/session`.
 *
 * @deprecated returns the individual's Blink user id; scope data on the store
 * id (`requireTenantId()`), use this only for "who did it" audit fields.
 */
export async function getUserIdFromRequest(): Promise<string | null> {
  return (await getSession())?.id ?? null;
}
