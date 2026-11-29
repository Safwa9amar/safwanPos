import "server-only";

import { getPosProfile, getPosSession, toLegacyRole } from "@/lib/blink/session";
import type { AuthUser } from "@/lib/blink/types/core";

/** The client-facing user: claims + `GET /pos/me`. `null` when signed out. */
export async function loadAuthUser(): Promise<AuthUser | null> {
  const session = await getPosSession();
  if (!session) return null;
  const me = await getPosProfile();
  if (!me) return null;

  const posRole = me.staff ? me.staff.role : "owner";
  return {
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
}
