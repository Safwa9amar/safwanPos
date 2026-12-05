import "server-only";

import type { AuthState } from "@/lib/blink/auth-state";
import { getPosProfileResult, getPosSession, toLegacyRole } from "@/lib/blink/session";
import type { AuthUser } from "@/lib/blink/types/core";

/**
 * The client-facing user: claims + `GET /pos/me`. When there is none, says why: `signed_out` (no session, or the API
 * said 401/403) or `unreachable` (valid session cookie, the API could not answer).
 */
export async function loadAuthUser(): Promise<AuthState> {
  const session = await getPosSession();
  if (!session) return { user: null, reason: "signed_out", storeId: null };
  const result = await getPosProfileResult();
  if (!result.me) return { user: null, reason: result.reason, storeId: session.storeId };
  const me = result.me;

  const posRole = me.staff ? me.staff.role : "owner";
  const user: AuthUser = {
    id: me.user.id,
    name: me.staff?.name ?? me.user.full_name,
    phone: me.user.phone,
    email: "",
    avatar: me.user.avatar,
    posRole,
    role: toLegacyRole(posRole),
    storeId: me.store.id,
    tenantId: me.store.id,
    store: me.store,
    stores: me.stores,
    staff: me.staff,
    ownerName: me.user.full_name,
  };
  return { user };
}
