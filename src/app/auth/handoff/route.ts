import { NextRequest, NextResponse } from "next/server";

import {
  POS_AT_COOKIE,
  POS_EMBED_COOKIE,
  POS_LOCK_COOKIE,
  POS_RT_COOKIE,
  atCookieOptions,
  embedCookieOptions,
  rtCookieOptions,
} from "@/lib/blink/cookies";
import type { PosTokenResponse } from "@/lib/blink/types/core";

/**
 * One-time handoff from the Blink merchant app: `/auth/handoff?code=…`.
 * Exchanges the code for POS tokens, sets the cookies and lands on /pos.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const login = (reason: string) => {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?error=${reason}`;
    return NextResponse.redirect(url);
  };
  if (!code) return login("handoff");

  const base = process.env.BLINK_API_URL?.replace(/\/+$/, "");
  if (!base) return login("config");

  let tokens: PosTokenResponse;
  try {
    const res = await fetch(`${base}/pos/auth/handoff`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ code }),
      cache: "no-store",
    });
    if (!res.ok) return login("handoff");
    tokens = (await res.json()) as PosTokenResponse;
  } catch {
    return login("network");
  }

  const url = request.nextUrl.clone();
  url.pathname = "/pos";
  // The till page clears the previous session's local leftovers once (AuthProvider), then drops this flag.
  url.search = "?signed_in=1";
  const response = NextResponse.redirect(url);
  response.cookies.set(POS_AT_COOKIE, tokens.access_token, atCookieOptions);
  response.cookies.set(POS_RT_COOKIE, tokens.refresh_token, rtCookieOptions);
  response.cookies.delete(POS_LOCK_COOKIE);
  response.cookies.set(POS_EMBED_COOKIE, "app", embedCookieOptions);
  return response;
}
