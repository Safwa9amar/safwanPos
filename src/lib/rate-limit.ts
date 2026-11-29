import { NextResponse } from "next/server";

/**
 * A small in-process sliding-window rate limiter.
 *
 * ---------------------------------------------------------------------------
 * IMPORTANT — READ BEFORE RELYING ON THIS IN PRODUCTION
 * ---------------------------------------------------------------------------
 * The counters live in this Node process's memory. That means:
 *
 *  - It only protects a SINGLE instance. Two containers, two Vercel lambdas,
 *    or a scaled-out deployment each keep their own counters, so the effective
 *    limit is `limit × instanceCount`.
 *  - It is reset by every deploy, cold start, and process restart. On a
 *    serverless platform a cold start can happen between two requests, so an
 *    attacker with enough concurrency sees a much weaker limit than configured.
 *  - It cannot be inspected, cleared, or alerted on from outside the process.
 *
 * The production answer is a SHARED store — Redis / Upstash
 * (`@upstash/ratelimit`), or your edge platform's own rate limiting (Vercel
 * Firewall, Cloudflare). Keep the call sites identical and swap the body of
 * `rateLimit()` for a shared-store implementation when you get there.
 *
 * Until then this is still worth having: it turns "unlimited credential
 * stuffing" and "unlimited password-reset mail-bomb" into something an
 * attacker has to work at, and it costs nothing.
 * ---------------------------------------------------------------------------
 */

export interface RateLimitOptions {
  /** Max number of requests allowed inside the window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
}

export interface RateLimitResult {
  /** False when the caller has exhausted the window and should be rejected. */
  ok: boolean;
  /** Requests left in the current window (0 when blocked). */
  remaining: number;
  /** Seconds until the window frees up. Suitable for a `Retry-After` header. */
  retryAfterSeconds: number;
}

/**
 * key -> timestamps (ms) of the hits still inside the window, oldest first.
 * A sliding window is used rather than a fixed bucket so that an attacker
 * cannot get 2× the limit by straddling a bucket boundary.
 */
const hits = new Map<string, number[]>();

/**
 * Hard cap on tracked keys, so a flood of unique IPs or emails cannot grow
 * this map without bound. When the cap is hit we sweep expired entries, and if
 * that is not enough we drop the oldest keys. Dropping a key only ever makes
 * the limiter more permissive for that key, never less — it can never lock a
 * legitimate user out.
 */
const MAX_TRACKED_KEYS = 10_000;

/** Longest window any caller uses; entries older than this are always dead. */
const SWEEP_AFTER_MS = 60 * 60 * 1000;

let lastSweep = 0;

function sweep(now: number): void {
  for (const [key, timestamps] of hits) {
    const newest = timestamps[timestamps.length - 1];
    if (newest === undefined || now - newest > SWEEP_AFTER_MS) {
      hits.delete(key);
    }
  }
  lastSweep = now;
}

/**
 * Records a hit for `key` and reports whether it is allowed.
 *
 * Call it once per request per dimension you want to limit. Dimensions should
 * be namespaced so they cannot collide, e.g. `login:ip:1.2.3.4` and
 * `login:email:a@b.com`.
 */
export function rateLimit(
  key: string,
  { limit, windowMs }: RateLimitOptions
): RateLimitResult {
  const now = Date.now();

  if (now - lastSweep > 60_000 || hits.size > MAX_TRACKED_KEYS) {
    sweep(now);
    if (hits.size > MAX_TRACKED_KEYS) {
      // Still too big: drop the oldest-inserted keys (Map preserves insertion
      // order) until we are back under the cap.
      const excess = hits.size - MAX_TRACKED_KEYS;
      let dropped = 0;
      for (const oldestKey of hits.keys()) {
        hits.delete(oldestKey);
        if (++dropped >= excess) break;
      }
    }
  }

  const windowStart = now - windowMs;
  const existing = hits.get(key) ?? [];

  // Drop the hits that have slid out of the window.
  let firstLiveIndex = 0;
  while (
    firstLiveIndex < existing.length &&
    existing[firstLiveIndex] <= windowStart
  ) {
    firstLiveIndex++;
  }
  const live = firstLiveIndex === 0 ? existing : existing.slice(firstLiveIndex);

  if (live.length >= limit) {
    hits.set(key, live);
    const oldest = live[0];
    return {
      ok: false,
      remaining: 0,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((oldest + windowMs - now) / 1000)
      ),
    };
  }

  live.push(now);
  hits.set(key, live);

  return {
    ok: true,
    remaining: limit - live.length,
    retryAfterSeconds: 0,
  };
}

/**
 * Best-effort client IP.
 *
 * Behind a proxy (Vercel, nginx, Cloudflare) the socket address is the proxy's,
 * so we read the forwarded headers. These headers are CLIENT-CONTROLLED unless
 * your proxy overwrites them — every mainstream host does, but if you self-host
 * make sure your reverse proxy sets `x-forwarded-for` rather than appending to
 * whatever the client sent, or an attacker can rotate this value freely.
 */
/**
 * Reads the current budget WITHOUT consuming one.
 *
 * Login uses this so that a successful sign-in costs nothing: only failures
 * are recorded, via {@link recordFailure}. Counting every attempt meant a shop
 * — whose terminals all share one public address behind NAT — burned its whole
 * allowance on ordinary morning sign-ins and locked itself out.
 */
export function peekRateLimit(
  key: string,
  { limit, windowMs }: RateLimitOptions
): RateLimitResult {
  const now = Date.now();
  const windowStart = now - windowMs;
  const live = (hits.get(key) ?? []).filter((at) => at > windowStart);

  if (live.length >= limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((live[0] + windowMs - now) / 1000)),
    };
  }
  return { ok: true, remaining: limit - live.length, retryAfterSeconds: 0 };
}

/** Records one failed attempt against `key`. */
export function recordFailure(key: string, { windowMs }: RateLimitOptions): void {
  const now = Date.now();
  const windowStart = now - windowMs;
  const live = (hits.get(key) ?? []).filter((at) => at > windowStart);
  live.push(now);
  hits.set(key, live);
}

/**
 * Forgets the failures recorded against `key`.
 *
 * Called after a correct password, so that someone who mistypes twice and then
 * gets it right starts clean rather than carrying the strikes for 15 minutes.
 */
export function clearRateLimit(key: string): void {
  hits.delete(key);
}

export function getClientIp(req: Request): string {
  const forwardedFor = req.headers.get("x-forwarded-for");
  if (forwardedFor) {
    // Left-most entry is the original client.
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) return first;
  }

  return (
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("cf-connecting-ip")?.trim() ||
    "unknown"
  );
}

/** The 429 every rate-limited route returns, with a `Retry-After` header. */
export function rateLimitResponse(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    { error: "Too many requests. Please try again later." },
    {
      status: 429,
      headers: { "Retry-After": String(result.retryAfterSeconds) },
    }
  );
}

/**
 * Convenience wrapper: checks several dimensions and returns a ready-made 429
 * for the first one that is exhausted, or `null` when the request may proceed.
 *
 * Checks stop at the first failure rather than recording a hit on every
 * dimension, so an already-blocked IP does not also burn the per-email budget
 * of the account it is guessing at.
 */
export function checkRateLimits(
  checks: Array<{ key: string } & RateLimitOptions>
): NextResponse | null {
  for (const { key, limit, windowMs } of checks) {
    const result = rateLimit(key, { limit, windowMs });
    if (!result.ok) return rateLimitResponse(result);
  }
  return null;
}

/** Window presets, so the numbers live in one place. */
export const RATE_LIMITS = {
  /** Credential checks. Tight — a human logs in a handful of times an hour. */
  /*
   * Generous, because an entire shop shares one public address behind NAT —
   * several terminals and a phone all look like a single client. This is a
   * backstop against a flood from one source, not the per-account defence.
   * Only FAILED attempts are counted.
   */
  LOGIN_PER_IP: { limit: 60, windowMs: 15 * 60 * 1000 },
  /* The real protection: credential stuffing targets one account at a time. */
  LOGIN_PER_EMAIL: { limit: 10, windowMs: 15 * 60 * 1000 },

  /** Account creation. */
  REGISTER_PER_IP: { limit: 5, windowMs: 60 * 60 * 1000 },

  /** Sends mail AND writes to the database on every call — keep it low. */
  PASSWORD_RESET_PER_IP: { limit: 5, windowMs: 60 * 60 * 1000 },
  PASSWORD_RESET_PER_EMAIL: { limit: 3, windowMs: 60 * 60 * 1000 },

  /** Each call is one Gemini completion plus 5-20 outbound scrapes. */
  AI_PRODUCT_SEARCH_PER_USER: { limit: 20, windowMs: 60 * 60 * 1000 },

  /** One Gemini vision call per receipt photo. */
  AI_RECEIPT_SCAN_PER_USER: { limit: 60, windowMs: 60 * 60 * 1000 },

  /** Token redemption endpoints — brute-forcing a 32-byte token is hopeless,
   *  but there is no reason to let anyone try at speed. */
  TOKEN_REDEEM_PER_IP: { limit: 20, windowMs: 15 * 60 * 1000 },
} as const;

/** Clears all counters. Test-only helper. */
export function __resetRateLimits(): void {
  hits.clear();
  lastSweep = 0;
}
