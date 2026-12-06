"use server";

import { codeOf } from "@/lib/blink/error-code";
import { blinkFetch } from "@/lib/blink/client";
import { AuthError, requireSession } from "@/lib/blink/session";
import { actionError } from "@/lib/blink/suppliers-api";
import { earningsParams, type ApiEarnings, type EarningsQuery } from "@/lib/blink/types/money";

/** Earnings — `GET /merchant/earnings` (owner only, all stores or one). */

const FALLBACK = "Something went wrong. Please try again.";

export type EarningsResult =
  | { ok: true; data: ApiEarnings }
  | { ok: false; error: string; code?: string };

export async function getEarnings(query: EarningsQuery): Promise<EarningsResult> {
  try {
    const session = await requireSession();
    if (session.posRole !== "owner") {
      throw new AuthError("Only the store owner can see earnings.", 403);
    }
    const data = await blinkFetch<ApiEarnings>("/merchant/earnings", {
      query: earningsParams(query),
    });
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: actionError(e, FALLBACK), code: codeOf(e) };
  }
}

export interface ScopeStore {
  id: string;
  name: string;
}

/** The owner's stores, for the earnings scope picker. Empty on failure. */
export async function getScopeStores(): Promise<ScopeStore[]> {
  try {
    const session = await requireSession();
    if (session.posRole !== "owner") return [];
    const res = await blinkFetch<{ stores: { id: string; name: string }[] }>("/merchant/stores");
    return (res.stores ?? []).map((s) => ({ id: s.id, name: s.name }));
  } catch (e) {
    actionError(e, FALLBACK);
    return [];
  }
}
