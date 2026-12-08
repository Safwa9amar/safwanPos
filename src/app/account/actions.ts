"use server";

import { revalidatePath } from "next/cache";

import { blinkFetch } from "@/lib/blink/client";
import { requirePermission, requireTenantId } from "@/lib/blink/session";
import type { ApiMerchantStore } from "@/lib/blink/types/store";
import { toDeletionBody, type DeletionReason } from "@/lib/blink/types/account";
import { failure, requireOwner, type Failure } from "./owner";

// ─── Store documents (the store page's Documents tab) ─────────────────

const DOC_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/** Uploads a scan (image or PDF, as a data URL) to the merchant bucket; returns its public URL. */
export async function uploadStoreDocument(dataUrl: string): Promise<{ url: string } | Failure> {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m || !DOC_TYPES.has(m[1])) return { error: "Unsupported file.", code: "invalid" };
  try {
    await requirePermission("online_manage");
    const res = await blinkFetch<{ url: string }>("/merchant/uploads", {
      method: "POST",
      body: { base64: m[2], content_type: m[1], kind: "document" },
    });
    return { url: res.url };
  } catch (e) {
    return failure(e);
  }
}

/** The values the Documents tab may change (a new scan URL, or NIF / NIS number). */
export interface DocumentChanges {
  commercial_register_front_url?: string;
  commercial_register_back_url?: string;
  nif?: string;
  nis?: string;
}

const DOC_FIELDS: (keyof DocumentChanges)[] = ["commercial_register_front_url", "commercial_register_back_url", "nif", "nis"];

/**
 * Saves changed documents (`PATCH /merchant/stores/{id}` → `documents`). The server replaces
 * the whole `documents` object, so the current one is read first and only the changed keys are
 * overwritten (optional extra documents survive). A new or edited value is "pending" with Blink again.
 */
export async function saveStoreDocuments(changes: DocumentChanges): Promise<{ store: ApiMerchantStore } | Failure> {
  const patch: Record<string, string> = {};
  for (const k of DOC_FIELDS) {
    const v = changes[k];
    if (typeof v !== "string") continue;
    const clean = v.trim();
    if (!clean || clean.length > 2000) return { error: "Invalid document.", code: "invalid" };
    patch[k] = clean;
  }
  if (Object.keys(patch).length === 0) return { error: "Nothing to save.", code: "empty" };
  try {
    await requirePermission("online_manage");
    const path = `/merchant/stores/${encodeURIComponent(await requireTenantId())}`;
    const current = await blinkFetch<{ store: ApiMerchantStore }>(path);
    const documents = { ...(current.store.documents ?? {}), ...patch };
    const res = await blinkFetch<{ store: ApiMerchantStore }>(path, { method: "PATCH", body: { documents } });
    revalidatePath("/store");
    return { store: res.store };
  } catch (e) {
    return failure(e);
  }
}

// ─── Account deletion (Data & privacy) ────────────────────────────────

/**
 * Files the deletion request (`POST /auth/account/deletion-request`); staff process it later.
 * 409 `blocked` = `dues` | `active_jobs` | `open_orders`: settle those first. The caller signs out on success.
 */
export async function requestAccountDeletion(
  reason: DeletionReason | null,
  feedback: string
): Promise<{ ok: true } | Failure> {
  try {
    await requireOwner();
    await blinkFetch("/auth/account/deletion-request", { method: "POST", body: toDeletionBody(reason, feedback) });
    return { ok: true };
  } catch (e) {
    return failure(e);
  }
}
