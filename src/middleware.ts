import { NextRequest, NextResponse } from "next/server";
import { isRouteEnabled } from "@/lib/features";
import { decodeJwt } from "jose";

import {
  POS_AT_COOKIE,
  POS_LOCK_COOKIE,
  POS_RT_COOKIE,
  atCookieOptions,
  rtCookieOptions,
} from "@/lib/blink/cookies";

type PosRole = "owner" | "manager" | "cashier" | "repair";

const ALL: PosRole[] = ["owner", "manager", "cashier", "repair"];
// Legacy mapping (safwanPos → Blink): ADMIN → owner|manager,
// CASHIER → cashier, PHONE_REPAIR → repair.
const ADMIN: PosRole[] = ["owner", "manager"];
const OWNER: PosRole[] = ["owner"];
const ADMIN_REPAIR: PosRole[] = ["owner", "manager", "repair"];

/*
 * Route gates, matched by prefix in array order, so a more specific path must
 * be listed BEFORE the prefix it extends (see `/settings/profile`).
 *
 * UX only. Server Actions never pass through this file: blink-server enforces
 * every gate again, and actions assert the role via `requirePosRole`.
 */
const protectedRoutes: { path: string; roles: PosRole[] }[] = [
  // Account-wide (owner only) — listed before "/store" because "/stores" shares its prefix.
  { path: "/stores", roles: OWNER },
  { path: "/blink-cash", roles: OWNER },
  { path: "/flexy/wallet", roles: OWNER },
  { path: "/earnings", roles: OWNER },
  { path: "/account", roles: OWNER },
  { path: "/dashboard", roles: ADMIN },
  { path: "/pricing", roles: ADMIN },
  { path: "/online", roles: ADMIN },
  { path: "/notifications", roles: ADMIN },
  { path: "/settings/profile", roles: ALL },
  { path: "/settings/sync/review", roles: ADMIN },
  { path: "/settings/sync", roles: ALL },
  { path: "/settings/backup", roles: OWNER },
  { path: "/settings/offline", roles: ADMIN },
  { path: "/settings/till", roles: ADMIN },
  { path: "/settings/shortcuts", roles: ALL },
  { path: "/settings/users", roles: ADMIN },
  { path: "/inventory", roles: ALL },
  { path: "/product-discovery", roles: ALL },
  { path: "/pos", roles: ALL },
  { path: "/flexy", roles: ["owner", "manager", "cashier"] },
  { path: "/orders", roles: ALL },
  { path: "/store", roles: ADMIN },
  { path: "/packs/till", roles: ADMIN },
  { path: "/packs", roles: ADMIN },
  { path: "/strategy", roles: ADMIN },
  { path: "/reports", roles: ADMIN_REPAIR },
  { path: "/stats", roles: ADMIN_REPAIR },
  { path: "/customers", roles: ALL },
  { path: "/debts", roles: ALL },
  { path: "/suppliers", roles: ALL },
  // Invoice scans change cost prices: owner + manager only (listed before "/purchases").
  { path: "/purchases/scan", roles: ADMIN },
  { path: "/purchases", roles: ALL },
  { path: "/repairs", roles: ADMIN_REPAIR },
  { path: "/expenses", roles: ADMIN_REPAIR },
  { path: "/cash-sessions", roles: ADMIN },
  // Customer display (second screen): every role, nothing but what the till window sends it.
  { path: "/display", roles: ALL },
  { path: "/settings", roles: ADMIN_REPAIR },
  { path: "/income", roles: ADMIN_REPAIR },
  { path: "/zakat", roles: ADMIN },
];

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
  const matched = protectedRoutes.find((r) => pathname.startsWith(r.path));
  if (matched && role !== "owner" && !matched.roles.includes(role)) {
    return finish(redirectTo(request, "/pos"));
  }

  return finish(NextResponse.next({ request }));
}

export const config = {
  matcher: [
    // Skip API routes, Next internals and anything with a file extension
    // (public assets: icons, manifest, logos).
    "/((?!api|_next/static|_next/image|.*\\..*).*)",
  ],
};
