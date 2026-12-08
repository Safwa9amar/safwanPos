"use client";

import { useCallback, useMemo } from "react";

import { useAuth } from "@/context/auth-context";
import { actorKey } from "@/lib/offline/roles";
import { can, ruleAllows, type PermKey, type PermRule, type PermSubject } from "@/lib/permissions";

/**
 * Who is acting, as a small object whose identity changes only when the role or the stored permissions change
 * (safe in effect dependency lists, unlike `user`).
 */
export function useActor(): PermSubject | null {
  const { user } = useAuth();
  const key = actorKey(user);
  return useMemo<PermSubject | null>(
    () => (user?.posRole ? { posRole: user.posRole, staff: user.staff?.permissions ? { permissions: user.staff.permissions } : null } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` summarises role + permissions
    [key]
  );
}

/** May the signed-in person do this? (owner always; staff = their override or their role's default) */
export function usePermission(key: PermKey): boolean {
  return can(useActor(), key);
}

/** `can(key)` / `allows(rule)` for a component that checks several keys. */
export function useCan(): { can: (key: PermKey) => boolean; allows: (rule: PermRule) => boolean; actor: PermSubject | null } {
  const actor = useActor();
  const canKey = useCallback((key: PermKey) => can(actor, key), [actor]);
  const allows = useCallback((rule: PermRule) => ruleAllows(actor, rule), [actor]);
  return { can: canKey, allows, actor };
}
