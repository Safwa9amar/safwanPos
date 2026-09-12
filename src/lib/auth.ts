import { cache } from "react";
import { cookies } from "next/headers";
import jwt from "jsonwebtoken";
import type { UserRole } from "@prisma/client";

import prisma from "@/lib/prisma";
import { env } from "@/lib/env";

/**
 * The authenticated caller, resolved on the server from the `token` cookie.
 *
 * `tenantId` is the id of the account that *owns* the data. A shop owner is
 * their own tenant; a cashier or technician the owner created reads and writes
 * the owner's records. Every query must be scoped on `tenantId`, never on
 * `id`, or staff accounts become isolated silos that cannot see the shop's
 * products, sales or customers.
 */
export interface SessionUser {
  /** The individual's own user id — use for audit trails ("who did this"). */
  id: string;
  /** The owning account's id — use for every data-scoping `where` clause. */
  tenantId: string;
  role: UserRole;
  email: string;
  name: string | null;
}

interface TokenPayload {
  userId: string;
  role?: UserRole;
  name?: string | null;
  email?: string;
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

/**
 * Reads and verifies the session.
 *
 * Memoised per request with React `cache`, so the several calls a single page
 * render makes cost one database round-trip, not one each.
 *
 * Returns `null` when there is no valid session. Never throws for an ordinary
 * signed-out caller.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get("token")?.value;
  if (!token) return null;

  let payload: TokenPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as TokenPayload;
  } catch {
    // Expired or tampered token. The middleware clears the cookie on the next
    // navigation; here we simply treat the caller as signed out.
    return null;
  }

  if (!payload?.userId) return null;

  // The tenant owner is read from the database rather than the token so that a
  // role change or a re-parented staff account takes effect immediately,
  // without waiting for the 7-day token to expire.
  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      createdById: true,
    },
  });

  if (!user) return null;

  return {
    id: user.id,
    tenantId: user.createdById ?? user.id,
    role: user.role,
    email: user.email,
    name: user.name,
  };
});

/** Like {@link getSession}, but throws `AuthError` when signed out. */
export async function requireSession(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) {
    throw new AuthError("You are not signed in.", 401);
  }
  return session;
}

/**
 * The tenant id to scope data queries on. This is the one-line call most
 * server actions need.
 */
export async function requireTenantId(): Promise<string> {
  return (await requireSession()).tenantId;
}

/** Asserts the caller holds one of `roles`, and returns the session. */
export async function requireRole(
  ...roles: UserRole[]
): Promise<SessionUser> {
  const session = await requireSession();
  if (!roles.includes(session.role)) {
    throw new AuthError(
      "You do not have permission to perform this action.",
      403
    );
  }
  return session;
}
