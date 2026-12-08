import { NextRequest, NextResponse } from "next/server";
import { isRouteEnabled } from "@/lib/features";
import { decodeJwt } from "jose";
import { cleanOverrides, mayOpen, startPageFor, type PermSubject } from "@/lib/permissions";

import {
  POS_AT_COOKIE,
  PERM_TTL_S,
  POS_LOCK_COOKIE,
  POS_PERM_COOKIE,
  POS_RT_COOKIE,
  atCookieOptions,
  permCookieOptions,
  rtCookieOptions,
} from "@/lib/blink/cookies";

type PosRole = "owner" | "manager" | "cashier" | "repair";

/*
 * Route gates live in `ROUTE_RULES` (src/lib/permissions.ts): each path needs a permission (or `owner`), matched by prefix in
 * order. A staff member's permissions = their stored overrides on top of their role's defaults.
 *
 * UX only. Server Actions never pass through this file: blink-server enforces
 * every gate again, and actions assert the permission via `requirePermission`.
 */

// `/scan/<token>`: the phone page of "send an invoice from your phone" — the link token is its credential.
const PUBLIC_PATHS = ["/login", "/signup", "/auth/handoff", "/auth/callback", "/scan"];
/** Refresh when fewer than this many seconds are left on the access token. */
const REFRESH_WINDOW_S = 10 * 60;

interface Claims {
  exp?: number;
  staff_id?: string | null;
  staff_role?: PosRole | null;
}

function decode(token: string | undefined): Claims | null {
  if (!token) return null;
  try {
    return decodeJwt(token) as Claims;
  } catch {
    return null;
  }
}

function roleOf(c: Claims): PosRole {
  return c.staff_id ? (c.staff_role ?? "cashier") : "owner";
}

interface PermCache {
  sid: string;
  at: number;
  p: Record<string, boolean> | null;
}

function readPermCache(raw: string | undefined, staffId: string): PermCache | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as PermCache;
    return c && c.sid === staffId && typeof c.at === "number" ? { sid: c.sid, at: c.at, p: cleanOverrides(c.p) as Record<string, boolean> | null } : null;
  } catch {
    return null;
  }
}

/** The signed-in staff member's stored overrides, from `GET /pos/me` (an older server sends none: role defaults apply). */
async function fetchOverrides(accessToken: string): Promise<Record<string, boolean> | null | undefined> {
  const base = process.env.BLINK_API_URL?.replace(/\/+$/, "");
  if (!base) return undefined;
  try {
    const res = await fetch(`${base}/pos/me`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
    if (!res.ok) return undefined;
    const me = (await res.json()) as { staff?: { permissions?: unknown } | null };
    return cleanOverrides(me.staff?.permissions) as Record<string, boolean> | null;
  } catch {
    return undefined;
  }
}

interface Tokens {
  access_token: string;
  refresh_token: string;
}

async function refresh(refreshToken: string): Promise<Tokens | null> {
  const base = process.env.BLINK_API_URL?.replace(/\/+$/, "");
  if (!base) return null;
  try {
    const res = await fetch(`${base}/pos/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = (await res.json()) as Tokens;
    return json.access_token && json.refresh_token ? json : null;
  } catch {
    return null;
  }
}

function redirectTo(request: NextRequest, path: string, clear = false) {
  const url = request.nextUrl.clone();
  url.pathname = path;
  url.search = "";
  const res = NextResponse.redirect(url);
  if (clear) {
    res.cookies.delete(POS_AT_COOKIE);
    res.cookies.delete(POS_RT_COOKIE);
    res.cookies.delete(POS_LOCK_COOKIE);
    res.cookies.delete(POS_PERM_COOKIE);
  }
  return res;
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  let at = request.cookies.get(POS_AT_COOKIE)?.value;
  const rt = request.cookies.get(POS_RT_COOKIE)?.value;
  let claims = decode(at);
  const now = Math.floor(Date.now() / 1000);

  // Silent refresh: expired or close to expiry.
  let rotated: Tokens | null = null;
  const remaining = claims?.exp ? claims.exp - now : -1;
  if (rt && remaining < REFRESH_WINDOW_S && pathname !== "/auth/handoff") {
    rotated = await refresh(rt);
    if (rotated) {
      at = rotated.access_token;
      claims = decode(at);
      request.cookies.set(POS_AT_COOKIE, rotated.access_token);
      request.cookies.set(POS_RT_COOKIE, rotated.refresh_token);
    }
  }

  const signedIn = !!claims && (claims.exp ?? 0) > now;

  const finish = (res: NextResponse) => {
    if (rotated) {
      res.cookies.set(POS_AT_COOKIE, rotated.access_token, atCookieOptions);
      res.cookies.set(POS_RT_COOKIE, rotated.refresh_token, rtCookieOptions);
    }
    return res;
  };

  if (isPublic) {
    if (signedIn && pathname.startsWith("/login")) {
      return finish(redirectTo(request, "/home"));
    }
    return finish(NextResponse.next({ request }));
  }

  // Background sync (`/sync-api/*`): it gets the silent token refresh above like any page, but it is a
  // fetch, not a page: answer JSON instead of redirecting, and let it through while the till is locked
  // (blink-server allows the three sync endpoints on a locked session).
  const isSyncApi = pathname.startsWith("/sync-api/");
  if (!signedIn) {
    return isSyncApi
      ? NextResponse.json({ error: "You are not signed in.", code: "unauthorized" }, { status: 401 })
      : redirectTo(request, "/login", true);
  }
  if (isSyncApi) return finish(NextResponse.next({ request }));

  // Locked till: everything except the PIN screen goes to /lock.
  const locked = request.cookies.get(POS_LOCK_COOKIE)?.value === "1";
  if (locked && pathname !== "/lock") {
    return finish(redirectTo(request, "/lock"));
  }

  // A switched-off feature (src/lib/features.ts) sends its URLs back to the till.
  if (!isRouteEnabled(pathname)) {
    return finish(redirectTo(request, "/pos"));
  }

  const role = roleOf(claims!);
  let subject: PermSubject = { posRole: role };
  let permCookie: PermCache | null = null;
  if (claims!.staff_id) {
    // Staff: their stored overrides, cached for PERM_TTL_S so a page does not cost a /pos/me call each time.
    const cached = readPermCache(request.cookies.get(POS_PERM_COOKIE)?.value, claims!.staff_id);
    let overrides = cached?.p ?? null;
    if (!cached || now - cached.at > PERM_TTL_S) {
      const fresh = at ? await fetchOverrides(at) : undefined;
      if (fresh !== undefined) {
        overrides = fresh;
        permCookie = { sid: claims!.staff_id, at: now, p: fresh };
      }
    }
    subject = { posRole: role, staff: { permissions: overrides } };
  }
  const withPerm = (res: NextResponse) => {
    if (permCookie) res.cookies.set(POS_PERM_COOKIE, JSON.stringify(permCookie), permCookieOptions);
    return res;
  };
  if (role !== "owner" && !mayOpen(subject, pathname)) {
    return finish(withPerm(redirectTo(request, startPageFor(subject))));
  }

  return finish(withPerm(NextResponse.next({ request })));
}

export const config = {
  matcher: [
    // Skip API routes, Next internals and anything with a file extension
    // (public assets: icons, manifest, logos).
    "/((?!api|_next/static|_next/image|.*\\..*).*)",
  ],
};
