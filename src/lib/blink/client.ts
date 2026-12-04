import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { POS_AT_COOKIE } from "@/lib/blink/cookies";

/** Error thrown for every non-2xx blink-server response. */
export class BlinkApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
    /** Parsed JSON error body (carries e.g. `attempts_left`, `retry_after`). */
    readonly body?: Record<string, unknown>
  ) {
    super(message);
    this.name = "BlinkApiError";
  }
}

export function blinkBaseUrl(): string {
  const url = process.env.BLINK_API_URL;
  if (!url) throw new Error("BLINK_API_URL is not set. See .env.example.");
  return url.replace(/\/+$/, "");
}

type Query = Record<string, string | number | boolean | null | undefined>;

export interface BlinkFetchOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  query?: Query;
  body?: unknown;
  /** Explicit bearer (used right after login, before the cookie exists). */
  token?: string;
  /** Bearer sent as-is (e.g. a Supabase or onboarding token); never redirects on 401. */
  bearer?: string;
  /** Public endpoint: send no Authorization and never redirect on 401. */
  anonymous?: boolean;
  signal?: AbortSignal;
}

function buildUrl(path: string, query?: Query): string {
  const url = new URL(`${blinkBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === "") continue;
      url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

/**
 * Server-only call to blink-server. Sends the `pos_at` cookie as a bearer.
 * 401 on an authenticated call → redirect to `/login` (the middleware has
 * already tried a refresh). Anything else non-2xx throws {@link BlinkApiError}.
 */
export async function blinkFetch<T = unknown>(
  path: string,
  options: BlinkFetchOptions = {}
): Promise<T> {
  const { method = "GET", query, body, token, bearer: rawBearer, anonymous, signal } = options;

  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (rawBearer) {
    headers.Authorization = `Bearer ${rawBearer}`;
  } else if (!anonymous) {
    const bearer = token ?? (await cookies()).get(POS_AT_COOKIE)?.value;
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
  }

  let res: Response;
  try {
    res = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal,
    });
  } catch (e) {
    throw new BlinkApiError(
      0,
      "network",
      e instanceof Error ? e.message : "Network error"
    );
  }

  if (res.status === 401 && !anonymous && !rawBearer) {
    redirect("/login");
  }
  // The till is locked server-side (POST /pos/staff/lock-screen): only the lock
  // screen's endpoints answer until a PIN unlocks it, whatever the cookies say.
  if (res.status === 423 && !anonymous && !rawBearer) {
    redirect("/lock");
  }

  const text = await res.text();
  let json: unknown = undefined;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
  }

  if (!res.ok) {
    const err = (json ?? {}) as { error?: string; message?: string; code?: string };
    throw new BlinkApiError(
      res.status,
      err.code,
      err.error ?? err.message ?? `Request failed (${res.status})`,
      json && typeof json === "object" ? (json as Record<string, unknown>) : undefined
    );
  }

  return json as T;
}
