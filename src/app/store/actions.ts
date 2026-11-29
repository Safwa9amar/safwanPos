"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { AuthError, getPosSession, requirePosRole, requireTenantId } from "@/lib/blink/session";
import type {
  ApiMerchantStore,
  ApiNotification,
  ApiNotificationList,
  ApiRequiredActions,
} from "@/lib/blink/types/store";
import { normalizeDeliveryTime } from "@/lib/store-delivery";
import { type RequiredActionView, toRequiredAction } from "@/lib/store-required-actions";

// The Blink app's merchant endpoints, called with the POS token (blink-server accepts it for the
// till's own store, owner / manager only). The store id always comes from the session.

type Failure = { error: string; code?: string };

function fail(e: unknown): Failure {
  if (e instanceof BlinkApiError) return { error: e.message, code: e.code };
  if (e instanceof AuthError) return { error: e.message, code: "forbidden" };
  return { error: e instanceof Error ? e.message : "Unexpected error" };
}

const storePath = async () => `/merchant/stores/${encodeURIComponent(await requireTenantId())}`;

export async function getStore(): Promise<{ store: ApiMerchantStore } | Failure> {
  try {
    await requirePosRole("manager");
    const res = await blinkFetch<{ store: ApiMerchantStore }>(await storePath());
    return { store: res.store };
  } catch (e) {
    return fail(e);
  }
}

const Shift = z.object({ open: z.string().regex(/^\d{2}:\d{2}$/), close: z.string().regex(/^\d{2}:\d{2}$/) });
const Hours = z.record(z.string(), z.object({ enabled: z.boolean(), shifts: z.array(Shift) }));

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable()
    .optional();

/** What the POS may change — same fields as the app's Store Settings. */
const PatchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: text(1000),
  phone: text(40),
  whatsapp: text(40),
  email: z
    .string()
    .trim()
    .max(160)
    .refine((v) => v === "" || z.string().email().safeParse(v).success)
    .transform((v) => v || null)
    .nullable()
    .optional(),
  logo: z.string().url().nullable().optional(),
  hours: Hours.optional(),
  is_open: z.boolean().optional(),
  manual_override: z.boolean().optional(),
  delivery_fee: z.number().min(0).max(1_000_000).optional(),
  min_order: z.number().min(0).max(1_000_000).optional(),
  delivery_time: z.string().nullable().optional(),
});
export type StorePatch = z.input<typeof PatchSchema>;

export async function updateStore(patch: StorePatch): Promise<{ store: ApiMerchantStore } | Failure> {
  const parsed = PatchSchema.safeParse(patch);
  if (!parsed.success) return { error: "Invalid store settings.", code: "invalid" };
  const body = { ...parsed.data };
  // Same canonical shape the app stores ("15-25 min"); unparsable legacy text is kept as is.
  if (typeof body.delivery_time === "string") {
    body.delivery_time = normalizeDeliveryTime(body.delivery_time) ?? (body.delivery_time.trim() || null);
  }
  try {
    await requirePosRole("manager");
    const res = await blinkFetch<{ store: ApiMerchantStore }>(await storePath(), { method: "PATCH", body });
    revalidatePath("/store");
    return { store: res.store };
  } catch (e) {
    return fail(e);
  }
}

/** Sends a rejected / deactivated store back to Blink's review. 409 codes: invalid_state, owner_leaving, stale. */
export async function resubmitStore(): Promise<{ store: ApiMerchantStore } | Failure> {
  try {
    await requirePosRole("manager");
    const res = await blinkFetch<{ store: ApiMerchantStore }>(`${await storePath()}/resubmit`, { method: "POST" });
    revalidatePath("/store");
    return { store: res.store };
  } catch (e) {
    return fail(e);
  }
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Uploads a (client-compressed) image data URL to the merchant bucket and returns its public URL. */
export async function uploadStoreImage(dataUrl: string): Promise<{ url: string } | Failure> {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m || !IMAGE_TYPES.has(m[1])) return { error: "Unsupported image.", code: "invalid" };
  try {
    await requirePosRole("manager");
    const res = await blinkFetch<{ url: string }>("/merchant/uploads", {
      method: "POST",
      body: { base64: m[2], content_type: m[1], kind: "image" },
    });
    return { url: res.url };
  } catch (e) {
    return fail(e);
  }
}

// ─── Required actions ───────────────────────────────────────────────

/** Header badge + panel. `null` = couldn't tell (keep the last value). */
export async function getRequiredActions(): Promise<{
  actions: RequiredActionView[];
  total: number;
  blocking: number;
} | null> {
  const session = await getPosSession();
  if (!session || (session.posRole !== "owner" && session.posRole !== "manager")) return null;
  try {
    const res = await blinkFetch<ApiRequiredActions>("/merchant/required-actions", {
      query: { store_id: session.tenantId },
    });
    return { actions: res.actions.map(toRequiredAction), total: res.total, blocking: res.blocking };
  } catch {
    return null;
  }
}

// ─── Notifications ──────────────────────────────────────────────────

/** The newest notifications + the unread count. `null` = couldn't tell. */
export async function getNotifications(
  limit = 20
): Promise<{ notifications: ApiNotification[]; unread: number } | null> {
  const session = await getPosSession();
  if (!session || (session.posRole !== "owner" && session.posRole !== "manager")) return null;
  try {
    const res = await blinkFetch<ApiNotificationList>("/notifications", { query: { page: 1, limit } });
    return { notifications: res.notifications, unread: res.unread_count };
  } catch {
    return null;
  }
}

export async function markNotificationRead(id: string): Promise<{ ok: true } | Failure> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: "Invalid notification." };
  try {
    await requirePosRole("manager");
    await blinkFetch(`/notifications/${id}/read`, { method: "PATCH" });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function markAllNotificationsRead(): Promise<{ ok: true } | Failure> {
  try {
    await requirePosRole("manager");
    await blinkFetch("/notifications/read-all", { method: "PATCH" });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
