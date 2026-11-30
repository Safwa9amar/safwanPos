"use server";

import { FEATURES } from "@/lib/features";
import { blinkFetch } from "@/lib/blink/client";
import type { PeekResponse, SearchKind, SearchResponse } from "@/lib/blink/types/search";

/**
 * `GET /pos/search`. Returns `null` on any failure (API down, 404 while the
 * endpoint is not deployed, 403): the palette then shows pages and actions
 * only, with a quiet "records unavailable" line.
 */
/** Records of a switched-off feature (repairs for now) never reach the palette. */
function withoutDisabledKinds(res: SearchResponse): SearchResponse {
  if (FEATURES.repairs) return res;
  return {
    ...res,
    top: res.top?.kind === "repair" ? null : res.top,
    groups: res.groups.filter((g) => g.kind !== "repair"),
  };
}

export async function searchAll(q: string, kinds?: SearchKind[]): Promise<SearchResponse | null> {
  const query = q.trim().slice(0, 100);
  if (!query) return null;
  try {
    const res = await blinkFetch<SearchResponse>("/pos/search", {
      query: { q: query, kinds: kinds?.length ? kinds.join(",") : undefined },
    });
    return withoutDisabledKinds(res);
  } catch {
    return null;
  }
}

/** `GET /pos/search/peek`; `null` when the record cannot be read. */
export async function peekRecord(kind: SearchKind, id: string): Promise<PeekResponse | null> {
  try {
    return await blinkFetch<PeekResponse>("/pos/search/peek", { query: { kind, id } });
  } catch {
    return null;
  }
}
