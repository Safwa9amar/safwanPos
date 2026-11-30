import "server-only";

import { cookies } from "next/headers";

import { blinkBaseUrl } from "@/lib/blink/client";
import { POS_AT_COOKIE } from "@/lib/blink/cookies";
import { getSession } from "@/lib/blink/session";

const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Backup route handlers: signed in as the OWNER (UX guard; blink-server enforces owner-only
 * again) -> forward to blink-server with the pos_at bearer and pass its answer through untouched.
 */
export async function forwardOwner(path: string, init: { method?: "GET" | "POST"; body?: string } = {}): Promise<Response> {
  const session = await getSession();
  if (!session) return json(401, { error: "You are not signed in.", code: "unauthorized" });
  if (session.posRole !== "owner") return json(403, { error: "Only the store owner can do this.", code: "pos_role_denied" });
  const token = (await cookies()).get(POS_AT_COOKIE)?.value;
  let res: Response;
  try {
    res = await fetch(`${blinkBaseUrl()}${path}`, {
      method: init.method ?? "GET",
      headers: {
        Accept: "application/json",
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: init.body,
      cache: "no-store",
    });
  } catch {
    return json(502, { error: "Could not reach the server.", code: "network" });
  }
  return res;
}

/** Pass a blink-server response through (streamed), with no caching. */
export function passthrough(res: Response, extra: Record<string, string> = {}): Response {
  return new Response(res.body, {
    status: res.status,
    headers: { "Content-Type": res.headers.get("content-type") ?? "application/json", "Cache-Control": "no-store", ...extra },
  });
}
