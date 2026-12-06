"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";

import { useAuth } from "@/context/auth-context";
import { ROLE_GROUPS, isPosRole, rolesForPath, type AccessGroup } from "@/lib/offline/roles";
import type { PosRole } from "@/lib/blink/types/core";

/**
 * The server's route gate (middleware.ts) does not run for a cached shell opened offline, so wrap every offline page in this.
 * It uses the EFFECTIVE role: the offline "acting staff" overlay is already applied by `useAuth()`, so a cashier who unlocked
 * the till offline gets the cashier's access on a shell that was cached for the owner.
 *
 *   <OfflineRoleGate>…</OfflineRoleGate>                      the roles the middleware allows for this URL (recommended)
 *   <OfflineRoleGate allow="admin">…</OfflineRoleGate>        a named group (owner | admin | admin_repair | all)
 *   <OfflineRoleGate allow={["owner","manager"]}>…           an explicit list
 *
 * Not allowed -> `router.replace("/pos")` (what the middleware does) and nothing is rendered. The owner always passes.
 * While the user is not known yet nothing is rendered (AuthGuard shows the loader / login).
 */
export function OfflineRoleGate({ allow, children, redirectTo = "/pos" }: { allow?: AccessGroup | PosRole[]; children: ReactNode; redirectTo?: string }) {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const role = user?.posRole ?? null;
  const roles: readonly PosRole[] | null = allow === undefined ? rolesForPath(pathname ?? "") : typeof allow === "string" ? ROLE_GROUPS[allow] : allow;
  const allowed = isPosRole(role) && (role === "owner" || roles === null || roles.includes(role));
  const known = isPosRole(role);
  useEffect(() => {
    if (known && !allowed) router.replace(redirectTo);
  }, [known, allowed, router, redirectTo]);
  return allowed ? <>{children}</> : null;
}
