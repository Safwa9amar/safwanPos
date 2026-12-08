import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { decodeJwt } from "jose";

import { blinkFetch } from "@/lib/blink/client";
import { reasonFromApiFailure, type AuthReason } from "@/lib/blink/auth-state";
import { POS_AT_COOKIE } from "@/lib/blink/cookies";
import { ruleAllows, type PermRule, type PermSubject } from "@/lib/permissions";
import type {
  LegacyRole,
  PosClaims,
  PosMeResponse,
  PosRole,
} from "@/lib/blink/types/core";

/*
 * ---------------------------------------------------------------------------
 * Session API for Blink POS (server side).
 *
 * The session is the `pos_at` JWT minted by blink-server. Claims are decoded
 * WITHOUT verification (we don't hold the secret): they only drive UI gating
 * and scoping hints. blink-server verifies the token on every call and
 * enforces every gate again — never trust these claims for authorization on
 * their own.
 *
 * MAPPING from the old safwanPos auth (`src/lib/auth.ts`, kept as a thin
 * adapter over this file):
 *
 *   tenantId                  → Blink store id (`store_id` claim)
 *   id (individual's user id) → Blink user id (`sub`)
 *   role  ADMIN               → owner | manager
 *         CASHIER             → cashier
 *         PHONE_REPAIR        → repair
 *   getSession()              → getSession() (claims only, no network)
 *   requireSession()          → requireSession()
 *   requireTenantId()         → requireTenantId()
 *   requireRole("ADMIN",…)    → requireRole(...) accepts legacy names AND
 *                               PosRoles; the owner always passes.
 *   requireActiveSubscription → no-op (billing is gone)
 *   subscriptionActive        → always true
 *   email                     → "" (no email auth); use `phone` via getPosProfile()
 *   name                      → null here; use getPosProfile() when the display
 *                               name is needed (it calls GET /pos/me, cached
 *                               per request).
 *
 * New code should use `requirePosRole("owner", "manager", …)` and `posRole`.
 * ---------------------------------------------------------------------------
 */

export interface SessionUser {
  /** Individual's own Blink user id — audit trails. */
  id: string;
  /** The store id. Scope EVERY data query on this. */
  tenantId: string;
  /** Same as tenantId, spelled for the new model. */
  storeId: string;
  /** Legacy role (see mapping above). */
  role: LegacyRole;
  /** New role: "owner" when no staff member is unlocked. */
  posRole: PosRole;
  /** The unlocked `pos_staff` row, or null when the owner is at the till. */
  staffId: string | null;
  sessionId: string | null;
  /** @deprecated no email auth. Always "". */
  email: string;
  /** @deprecated claims carry no name; use getPosProfile(). */
  name: string | null;
  /** @deprecated billing is gone. Always true. */
  subscriptionActive: true;
}

/** Thrown when the caller is not signed in or lacks the required role. */
export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: 401 | 403
  ) {
    super(message);
    this.name = "AuthError";
  }
}

const LEGACY_FROM_POS: Record<PosRole, LegacyRole> = {
  owner: "ADMIN",
  manager: "ADMIN",
  cashier: "CASHIER",
  repair: "PHONE_REPAIR",
};

export function toLegacyRole(role: PosRole): LegacyRole {
  return LEGACY_FROM_POS[role];
}

/** Roles a legacy gate name stands for. */
const POS_FROM_LEGACY: Record<LegacyRole, PosRole[]> = {
  ADMIN: ["owner", "manager"],
  CASHIER: ["cashier"],
  PHONE_REPAIR: ["repair"],
};

export function decodePosToken(token: string | undefined): PosClaims | null {
  if (!token) return null;
  try {
    const c = decodeJwt(token) as unknown as PosClaims;
    if (!c.sub || !c.store_id) return null;
    if (c.typ && c.typ !== "pos") return null;
    return c;
  } catch {
    return null;
  }
}

export function posRoleFromClaims(c: PosClaims): PosRole {
  return c.staff_id ? (c.staff_role ?? "cashier") : "owner";
}

/**
 * Decodes the session from the `pos_at` cookie. No network. `null` when signed
 * out or the token has expired (the middleware refreshes before this point).
 * Memoised per request.
 */
export const getPosSession = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(POS_AT_COOKIE)?.value;
  const claims = decodePosToken(token);
  if (!claims) return null;
  if (claims.exp && claims.exp * 1000 <= Date.now()) return null;

  const posRole = posRoleFromClaims(claims);
  return {
    id: claims.sub,
    tenantId: claims.store_id,
    storeId: claims.store_id,
    role: toLegacyRole(posRole),
    posRole,
    staffId: claims.staff_id ?? null,
    sessionId: claims.sid ?? null,
    email: "",
    name: null,
    subscriptionActive: true,
  };
});

/** Legacy name. */
export const getSession = getPosSession;

/** Like {@link getPosSession}, but throws `AuthError(401)` when signed out. */
export async function requireSession(): Promise<SessionUser> {
  const session = await getPosSession();
  if (!session) throw new AuthError("You are not signed in.", 401);
  return session;
}

/** The store id to scope data on. */
export async function requireTenantId(): Promise<string> {
  return (await requireSession()).tenantId;
}

/**
 * Asserts the caller holds one of `roles` (owner always passes) and returns
 * the session. Server-side UX guard only — blink-server enforces the gate too.
 */
export async function requirePosRole(...roles: PosRole[]): Promise<SessionUser> {
  const session = await requireSession();
  if (session.posRole !== "owner" && !roles.includes(session.posRole)) {
    throw new AuthError("You do not have permission to perform this action.", 403);
  }
  return session;
}

/** Who is acting with their stored permission overrides (staff: from `GET /pos/me`, memoised per request; on failure the role's defaults). */
export async function getPosSubject(): Promise<PermSubject | null> {
  const session = await getPosSession();
  if (!session) return null;
  if (session.posRole === "owner") return { posRole: "owner" };
  const result = await getPosProfileResult();
  return { posRole: session.posRole, staff: { permissions: result.me?.staff?.permissions ?? null } };
}

/** Does the signed-in person pass this rule? (false when signed out) */
export async function sessionMay(rule: PermRule): Promise<boolean> {
  return ruleAllows(await getPosSubject(), rule);
}

/**
 * Asserts the caller holds the permission (owner always passes) and returns the session. Replaces `requirePosRole` for
 * everything a staff member can be granted. Server-side UX guard only: blink-server enforces the same permission.
 */
export async function requirePermission(rule: PermRule): Promise<SessionUser> {
  const session = await requireSession();
  if (!(await sessionMay(rule))) throw new AuthError("You do not have permission to perform this action.", 403);
  return session;
}

/** Legacy gate: accepts old role names (ADMIN/CASHIER/PHONE_REPAIR) or PosRoles. */
export async function requireRole(
  ...roles: (LegacyRole | PosRole)[]
): Promise<SessionUser> {
  const allowed = roles.flatMap((r) =>
    r in POS_FROM_LEGACY ? POS_FROM_LEGACY[r as LegacyRole] : [r as PosRole]
  );
  return requirePosRole(...allowed);
}

/** @deprecated billing is gone — returns the session. */
export async function requireActiveSubscription(): Promise<SessionUser> {
  return requireSession();
}

/**
 * `GET /pos/me`, memoised per request: user, current store, all owned stores
 * and the unlocked staff member. Use for display names / the store switcher.
 */
export const getPosProfileResult = cache(
  async (): Promise<{ me: PosMeResponse } | { me: null; reason: AuthReason }> => {
    if (!(await getPosSession())) return { me: null, reason: "signed_out" };
    try {
      return { me: await blinkFetch<PosMeResponse>("/pos/me") };
    } catch (e) {
      return { me: null, reason: reasonFromApiFailure(e) };
    }
  }
);

export const getPosProfile = cache(async (): Promise<PosMeResponse | null> => (await getPosProfileResult()).me);
