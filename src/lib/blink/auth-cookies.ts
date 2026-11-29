import "server-only";

import { cookies } from "next/headers";

import {
  POS_AT_COOKIE,
  POS_LOCK_COOKIE,
  POS_RT_COOKIE,
  atCookieOptions,
  lockCookieOptions,
  rtCookieOptions,
} from "@/lib/blink/cookies";
import type { PosTokenResponse } from "@/lib/blink/types/core";

/** Writes both session cookies (server actions / route handlers only). */
export async function setSessionCookies(
  tokens: Pick<PosTokenResponse, "access_token" | "refresh_token">
) {
  const jar = await cookies();
  jar.set(POS_AT_COOKIE, tokens.access_token, atCookieOptions);
  jar.set(POS_RT_COOKIE, tokens.refresh_token, rtCookieOptions);
}

export async function clearSessionCookies() {
  const jar = await cookies();
  jar.delete(POS_AT_COOKIE);
  jar.delete(POS_RT_COOKIE);
  jar.delete(POS_LOCK_COOKIE);
}

export async function setLocked(locked: boolean) {
  const jar = await cookies();
  if (locked) jar.set(POS_LOCK_COOKIE, "1", lockCookieOptions);
  else jar.delete(POS_LOCK_COOKIE);
}
