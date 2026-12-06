"use server";

import { codeOf } from "@/lib/blink/error-code";
import { revalidatePath } from "next/cache";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { AuthError, getPosSession, requirePosRole } from "@/lib/blink/session";
import { actionError } from "@/lib/blink/suppliers-api";
import {
  type ApiGlobalDashboardResponse,
  type DashPeriod,
  type GlobalDashboardData,
  parsePeriod,
  toGlobalDashboard,
} from "@/lib/blink/types/dashboard";
import { type ApiOwnedStore, CreateStoreSchema } from "@/lib/blink/types/stores";

/**
 * My stores — the SAME merchant endpoints the Blink app calls, with the POS token. These are the
 * owner's account-wide screens (blink-server `posMerchantAccess`, level "account"): staff never
 * reach them, and the owner reads every store, not only the till's.
 */

export type Failure = { error: string; code?: string };

const FALLBACK = "Something went wrong. Please try again.";

function fail(e: unknown): Failure {
  if (e instanceof AuthError) return { error: e.message, code: "forbidden" };
  const message = actionError(e, FALLBACK);
  return { error: message, code: codeOf(e) };
}

/** Owner only: `requirePosRole("owner")` lets the owner through and turns every staff role away. */
const owner = () => requirePosRole("owner");

export interface StoresPageData {
  stores: ApiOwnedStore[];
  /** The till's store (the "Current" one). */
  currentId: string;
  error?: string;
  /** Machine code of `error` (`network` = Blink unreachable): lets the offline layer tell "no connection" from "refused". */
  code?: string;
}

/** Every store of the owner, with its lifetime figures. */
export async function getStoresPageData(): Promise<StoresPageData> {
  const session = await getPosSession();
  const currentId = session?.tenantId ?? "";
  try {
    await owner();
    const res = await blinkFetch<{ stores: ApiOwnedStore[] }>("/merchant/stores");
    return { stores: res.stores, currentId };
  } catch (e) {
    const f = fail(e);
    return { stores: [], currentId, error: f.error, code: f.code };
  }
}

export async function getOwnedStore(id: string): Promise<{ store: ApiOwnedStore } | Failure> {
  try {
    await owner();
    const res = await blinkFetch<{ store: ApiOwnedStore }>(`/merchant/stores/${encodeURIComponent(id)}`);
    return { store: res.store };
  } catch (e) {
    return fail(e);
  }
}

/** The all-stores dashboard (`GET /merchant/dashboard/global`). */
export async function getGlobalDashboard(period: DashPeriod): Promise<{ data: GlobalDashboardData } | Failure> {
  try {
    await owner();
    const p = parsePeriod(period);
    const res = await blinkFetch<ApiGlobalDashboardResponse>("/merchant/dashboard/global", { query: { period: p } });
    return { data: toGlobalDashboard(p, res) };
  } catch (e) {
    return fail(e);
  }
}

// ─── Create a store ─────────────────────────────────────────────────

const UPLOAD_TYPES: Record<"image" | "document", Set<string>> = {
  image: new Set(["image/jpeg", "image/png", "image/webp"]),
  document: new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
};
/** The server caps the decoded file at 8 MB; stop earlier than a doomed request. */
const MAX_DATA_URL = 11_500_000;

/** Uploads a photo or a verification document (a client-compressed data URL) and returns its public URL. */
export async function uploadMerchantFile(dataUrl: string, kind: "image" | "document"): Promise<{ url: string } | Failure> {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m || !UPLOAD_TYPES[kind]?.has(m[1])) return { error: "Unsupported file.", code: "invalid" };
  if (dataUrl.length > MAX_DATA_URL) return { error: "File too large (max 8MB).", code: "too_large" };
  try {
    await owner();
    const res = await blinkFetch<{ url: string }>("/merchant/uploads", {
      method: "POST",
      body: { base64: m[2], content_type: m[1], kind },
    });
    return { url: res.url };
  } catch (e) {
    return fail(e);
  }
}

/** `POST /merchant/stores`: the new store lands under review (it cannot run the till until approved). */
export async function createStore(input: unknown): Promise<{ store: ApiOwnedStore } | Failure> {
  const parsed = CreateStoreSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid store details.", code: "invalid" };
  try {
    await owner();
    const res = await blinkFetch<{ store: ApiOwnedStore }>("/merchant/stores", { method: "POST", body: parsed.data });
    revalidatePath("/stores");
    return { store: res.store };
  } catch (e) {
    return fail(e);
  }
}
