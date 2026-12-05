import type { BeatBody, BeatResponse, PullResponse, PushBody, PushResponse } from "@/lib/offline/types";

/**
 * Why a sync call failed.
 *  offline        no internet, or our server could not reach Blink or its own upstream (502/503/504, code network / pull_failed): keep the queue, try later
 *  auth           signed out / session ended: the cashier must sign in again
 *  locked         the server refused because the till is locked (should not happen for sync)
 *  device_retired the owner retired this till
 *  server         anything else: a bug or a bad request; shown as "Sync problem"
 */
export type TransportErrorKind = "offline" | "auth" | "locked" | "device_retired" | "server";

export class TransportError extends Error {
  constructor(
    readonly kind: TransportErrorKind,
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "TransportError";
  }
}

export interface SyncTransport {
  beat(body: BeatBody): Promise<BeatResponse>;
  push(body: PushBody): Promise<PushResponse>;
  pull(cursor: string | null, page?: { table: string; after: string }): Promise<PullResponse>;
}

/** Talks to the same-origin `/sync-api/*` bridge (which adds the httpOnly POS token). */
export function httpTransport(fetchImpl: typeof fetch = fetch): SyncTransport {
  async function call<T>(path: string, timeoutMs: number, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(path, { ...init, cache: "no-store", signal: AbortSignal.timeout(timeoutMs), headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
    } catch (e) {
      throw new TransportError("offline", 0, e instanceof Error ? e.message : "Network error");
    }
    // A captive portal answers 200 with HTML; a real answer is always JSON.
    if (!(res.headers.get("content-type") ?? "").includes("application/json")) {
      throw new TransportError("offline", res.status, "Not a Blink answer");
    }
    let body: { error?: string; code?: string };
    try {
      body = (await res.json()) as { error?: string; code?: string };
    } catch (e) {
      // The timeout or a dropped connection can hit while the body is still streaming.
      if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError" || e instanceof TypeError)) {
        throw new TransportError("offline", 0, e.message);
      }
      body = {};
    }
    if (res.ok) return body as T;
    const message = body.error ?? `HTTP ${res.status}`;
    if (res.status === 401) throw new TransportError("auth", 401, message);
    if (res.status === 423) throw new TransportError("locked", 423, message);
    if (body.code === "device_retired") throw new TransportError("device_retired", res.status, message);
    if (body.code === "network" || body.code === "pull_failed" || res.status === 502 || res.status === 503 || res.status === 504) {
      throw new TransportError("offline", res.status, message);
    }
    throw new TransportError("server", res.status, message);
  }

  return {
    beat: (body) => call<BeatResponse>("/sync-api/beat", 20_000, { method: "POST", body: JSON.stringify(body) }),
    push: (body) => call<PushResponse>("/sync-api/push", 30_000, { method: "POST", body: JSON.stringify(body) }),
    pull: (cursor, page) => {
      const q = new URLSearchParams();
      if (cursor) q.set("cursor", cursor);
      if (page) {
        q.set("table", page.table);
        q.set("after", page.after);
      }
      const qs = q.toString();
      return call<PullResponse>(`/sync-api/pull${qs ? `?${qs}` : ""}`, 20_000);
    },
  };
}
