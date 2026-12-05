import "server-only";

import { cookies } from "next/headers";

import { blinkBaseUrl } from "@/lib/blink/client";
import { POS_AT_COOKIE } from "@/lib/blink/cookies";

const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * `/sync-api/*` -> blink-server `/pos/sync/*` with the httpOnly POS token. The browser never sees the token.
 * These routes are NOT under `/api` on purpose: `src/middleware.ts` skips `/api`, and the middleware is
 * what silently refreshes the 12 h access token. blink-server enforces every rule; this only forwards.
 */
export async function forwardSync(path: string, init: { method?: "GET" | "POST"; body?: string } = {}, userAgent?: string | null): Promise<Response> {
  const token = (await cookies()).get(POS_AT_COOKIE)?.value;
  if (!token) return json(401, { error: "You are not signed in.", code: "unauthorized" });
  let res: Response;
  try {
    res = await fetch(`${blinkBaseUrl()}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        // This runs on our server, so Blink would otherwise see Node's user agent instead of the till's browser.
        ...(userAgent ? { "X-Till-User-Agent": userAgent.slice(0, 300) } : {}),
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body,
      cache: "no-store",
    });
  } catch {
    return json(502, { error: "Could not reach the server.", code: "network" });
  }
  return new Response(res.body, {
    status: res.status,
    headers: { "Content-Type": res.headers.get("content-type") ?? "application/json", "Cache-Control": "no-store" },
  });
}
