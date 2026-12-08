"use server";

import { revalidatePath } from "next/cache";

import { blinkFetch } from "@/lib/blink/client";
import { requirePermission, requireTenantId } from "@/lib/blink/session";
import { actionError } from "@/lib/blink/suppliers-api";
import {
  isDraftValid,
  toApiPackBody,
  toPack,
  toPackIdeas,
  toPackProduct,
  type ApiPack,
  type ApiPackProduct,
  type ApiPackSuggestion,
  type Pack,
  type PackDraft,
  type PackIdea,
  type PackProduct,
  type PackStatus,
} from "@/lib/blink/types/packs";

/**
 * Packs management — the SAME merchant endpoints the Blink app calls, so the
 * review rules (free delivery → staff review, staff holds, `reviewed_at`)
 * live only on blink-server. Owner / manager only (the server enforces it
 * too). Store scope = the POS token's store.
 */

export type PackActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? { data?: undefined } : { data: T }))
  | { ok: false; error: string; code?: "stale" | "forbidden" | "channel" };

const FALLBACK = "Something went wrong. Please try again.";

function fail(error: unknown): { ok: false; error: string; code?: "stale" | "forbidden" | "channel" } {
  const status = (error as { status?: number })?.status;
  const code = (error as { code?: string })?.code;
  const message = actionError(error, FALLBACK);
  if (status === 409 && code === "stale") return { ok: false, error: message, code: "stale" };
  if (code === "pack_channel_required") return { ok: false, error: message, code: "channel" };
  if (status === 403 || (error as { name?: string })?.name === "AuthError") {
    return { ok: false, error: message, code: "forbidden" };
  }
  return { ok: false, error: message };
}

export interface PacksPageData {
  packs: Pack[];
  products: PackProduct[];
  ideas: PackIdea[];
  /** The store's own delivery fee (pack summary "Delivery Price"). */
  deliveryFee: number;
  error?: string;
  /** Ideas failed to load (the page still works). */
  ideasError?: boolean;
}

/** Everything the packs page needs, loaded in parallel. */
export async function getPacksPageData(): Promise<PacksPageData> {
  const empty: PacksPageData = { packs: [], products: [], ideas: [], deliveryFee: 0 };
  try {
    await requirePermission("online_manage");
    const storeId = await requireTenantId();
    const [packs, products, suggestions, store] = await Promise.allSettled([
      blinkFetch<{ packs: ApiPack[] }>(`/merchant/stores/${storeId}/packs`),
      blinkFetch<{ products: ApiPackProduct[] }>(`/merchant/stores/${storeId}/products`),
      blinkFetch<{ suggestions: ApiPackSuggestion[] }>(`/merchant/stores/${storeId}/pack-suggestions`),
      blinkFetch<{ store: { delivery_fee?: number | string } }>(`/merchant/stores/${storeId}`),
    ]);
    // A redirect (401 / locked till) must not be swallowed.
    for (const r of [packs, products, suggestions, store]) {
      if (r.status === "rejected") actionError(r.reason, FALLBACK);
    }
    if (packs.status === "rejected") return { ...empty, error: actionError(packs.reason, FALLBACK) };
    return {
      packs: packs.value.packs
        .map(toPack)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      products: products.status === "fulfilled" ? products.value.products.map(toPackProduct) : [],
      ideas: suggestions.status === "fulfilled" ? toPackIdeas(suggestions.value.suggestions) : [],
      ideasError: suggestions.status === "rejected",
      deliveryFee:
        store.status === "fulfilled" ? Number(store.value.store?.delivery_fee) || 0 : 0,
    };
  } catch (error) {
    return { ...empty, error: actionError(error, FALLBACK) };
  }
}

/** Uploads a cover image (`data:` URL from the browser) via `/merchant/uploads`. */
export async function uploadPackImage(dataUrl: string): Promise<PackActionResult<string>> {
  try {
    await requirePermission("online_manage");
    const m = /^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/.exec(dataUrl);
    if (!m) return { ok: false, error: "Unsupported image." };
    const { url } = await blinkFetch<{ url: string }>("/merchant/uploads", {
      method: "POST",
      body: { base64: m[2], content_type: m[1], kind: "image" },
    });
    return { ok: true, data: url };
  } catch (error) {
    return fail(error);
  }
}

/** Create a pack. The server decides the status (`under_review` for free delivery). */
export async function createPack(draft: PackDraft): Promise<PackActionResult<Pack>> {
  try {
    await requirePermission("online_manage");
    if (!draft.sellOnline && !draft.sellPos) return { ok: false, code: "channel", error: "A pack must be sold somewhere." };
    if (!isDraftValid(draft)) return { ok: false, error: "Name and at least one item are required." };
    const storeId = await requireTenantId();
    const { pack } = await blinkFetch<{ pack: ApiPack }>(`/merchant/stores/${storeId}/packs`, {
      method: "POST",
      body: toApiPackBody(draft),
    });
    revalidatePath("/packs");
    return { ok: true, data: toPack(pack) };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Edit a pack. `expectedUpdatedAt` is the `updated_at` the form was opened
 * with: if the pack changed since (e.g. Blink reviewed it) → `code: "stale"`
 * so the merchant reloads instead of overwriting. The server applies the same
 * check against the row its review rules ran on (409 `stale`).
 */
export async function updatePack(
  id: string,
  draft: PackDraft,
  expectedUpdatedAt: string
): Promise<PackActionResult<Pack>> {
  try {
    await requirePermission("online_manage");
    if (!draft.sellOnline && !draft.sellPos) return { ok: false, code: "channel", error: "A pack must be sold somewhere." };
    if (!isDraftValid(draft)) return { ok: false, error: "Name and at least one item are required." };
    const storeId = await requireTenantId();
    const { packs } = await blinkFetch<{ packs: ApiPack[] }>(`/merchant/stores/${storeId}/packs`);
    const current = packs.find((p) => p.id === id);
    if (!current) return { ok: false, error: "Bundle not found." };
    if (Date.parse(current.updated_at) !== Date.parse(expectedUpdatedAt)) {
      return {
        ok: false,
        code: "stale",
        error: "This item changed while you were editing it. Reload and try again.",
      };
    }
    const { pack } = await blinkFetch<{ pack: ApiPack }>(`/merchant/packs/${id}`, {
      method: "PATCH",
      body: toApiPackBody(draft),
    });
    revalidatePath("/packs");
    return { ok: true, data: toPack(pack) };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Deactivate / reactivate / archive / cancel a review request. The server
 * decides the final status: asking for `active` can come back `under_review`.
 */
export async function setPackStatus(
  id: string,
  status: Exclude<PackStatus, "under_review">
): Promise<PackActionResult<Pack>> {
  try {
    await requirePermission("online_manage");
    const { pack } = await blinkFetch<{ pack: ApiPack }>(`/merchant/packs/${id}`, {
      method: "PATCH",
      body: { status },
    });
    revalidatePath("/packs");
    return { ok: true, data: toPack(pack) };
  } catch (error) {
    return fail(error);
  }
}

export async function deletePack(id: string): Promise<PackActionResult> {
  try {
    await requirePermission("online_manage");
    await blinkFetch(`/merchant/packs/${id}`, { method: "DELETE" });
    revalidatePath("/packs");
    return { ok: true };
  } catch (error) {
    return fail(error);
  }
}
