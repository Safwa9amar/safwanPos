import type { RescueBody, RescueSlice } from "@/lib/offline/rescue-format";

/** Why a rescue upload failed; each one has a text under `offline.rescue.error.*`. */
export type RescueFailure = "offline" | "auth" | "denied" | "too_large" | "wrong_store" | "unknown_device" | "server";

export class RescueError extends Error {
  constructor(
    readonly reason: RescueFailure,
    /** HTTP status when the server answered (400 = the slice was rejected as unreadable). */
    readonly status?: number
  ) {
    super(reason);
    this.name = "RescueError";
  }
}

/** Sends one slice of a rescue file through the `/sync-api/rescue` bridge (owner / manager only; the server decides). */
export async function sendRescueSlice(body: RescueBody, fetchImpl: typeof fetch = fetch): Promise<RescueSlice> {
  let res: Response;
  try {
    res = await fetchImpl("/sync-api/rescue", {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(60_000),
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new RescueError("offline");
  }
  if (!(res.headers.get("content-type") ?? "").includes("application/json")) throw new RescueError("offline");
  let json: { code?: string; results?: RescueSlice["results"] } = {};
  try {
    json = (await res.json()) as typeof json;
  } catch {
    throw new RescueError(res.ok ? "server" : "offline");
  }
  if (res.ok) {
    if (!Array.isArray(json.results)) throw new RescueError("server");
    return { results: json.results };
  }
  if (res.status === 401) throw new RescueError("auth");
  if (res.status === 403 || json.code === "pos_role_denied") throw new RescueError("denied");
  if (res.status === 413 || json.code === "too_large") throw new RescueError("too_large");
  if (json.code === "wrong_store") throw new RescueError("wrong_store");
  if (json.code === "unknown_device") throw new RescueError("unknown_device");
  if (json.code === "network" || res.status === 502 || res.status === 503 || res.status === 504) throw new RescueError("offline");
  throw new RescueError("server", res.status);
}
