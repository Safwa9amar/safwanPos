"use server";

import { revalidatePath } from "next/cache";

import { failure, requireOwner, type Failure } from "@/app/account/owner";
import { blinkFetch } from "@/lib/blink/client";
import type { ApiRequiredActions } from "@/lib/blink/types/store";
import {
  isValidPin,
  type ApiAuthUser,
  type UpdateProfileBody,
} from "@/lib/blink/types/account";

// The Blink app's account endpoints (`/auth/*`), reached with the owner's POS token.

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** The owner's profile (`GET /auth/profile`). */
export async function getProfile(): Promise<{ user: ApiAuthUser } | Failure> {
  try {
    await requireOwner();
    const res = await blinkFetch<{ user: ApiAuthUser }>("/auth/profile");
    return { user: res.user };
  } catch (e) {
    return failure(e);
  }
}

/** Saves the changed fields (`PATCH /auth/profile`). */
export async function updateProfile(patch: UpdateProfileBody): Promise<{ user: ApiAuthUser } | Failure> {
  if (!patch || Object.keys(patch).length === 0) return { error: "Nothing to save.", code: "empty" };
  try {
    await requireOwner();
    const res = await blinkFetch<{ user: ApiAuthUser }>("/auth/profile", { method: "PATCH", body: patch });
    // The till's header shows the owner's name and picture.
    revalidatePath("/", "layout");
    return { user: res.user };
  } catch (e) {
    return failure(e);
  }
}

/** Uploads a (client-compressed) image data URL as the avatar, then saves it on the profile. */
export async function uploadAvatar(dataUrl: string): Promise<{ url: string; user: ApiAuthUser } | Failure> {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m || !IMAGE_TYPES.has(m[1])) return { error: "Unsupported image.", code: "invalid" };
  try {
    await requireOwner();
    const { url } = await blinkFetch<{ url: string }>("/auth/avatar", {
      method: "POST",
      body: { image_base64: m[2], content_type: m[1] },
    });
    const res = await blinkFetch<{ user: ApiAuthUser }>("/auth/profile", {
      method: "PATCH",
      body: { profile_picture: url },
    });
    revalidatePath("/", "layout");
    return { url, user: res.user };
  } catch (e) {
    return failure(e);
  }
}

/**
 * Whether a PIN is already set: the server lists `pin_not_set` among the store's
 * required actions otherwise. `null` = couldn't tell.
 */
export async function getPinState(): Promise<{ hasPin: boolean } | null> {
  try {
    const session = await requireOwner();
    const res = await blinkFetch<ApiRequiredActions>("/merchant/required-actions", {
      query: { store_id: session.tenantId },
    });
    return { hasPin: !res.actions.some((a) => a.kind === "pin_not_set") };
  } catch {
    return null;
  }
}

/** First PIN (`POST /auth/pin/setup`): the PIN that authorizes Blink Cash and dues payments. */
export async function setupPin(pin: string): Promise<{ ok: true } | Failure> {
  if (!isValidPin(pin)) return { error: "The PIN must be 4 digits.", code: "invalid" };
  try {
    await requireOwner();
    await blinkFetch("/auth/pin/setup", { method: "POST", body: { pin } });
    return { ok: true };
  } catch (e) {
    return failure(e, true);
  }
}

/** New PIN (`POST /auth/pin/change`). 403 = wrong current PIN (`attemptsLeft`) or `pin_locked` (`retryAfter`). */
export async function changePin(currentPin: string, newPin: string): Promise<{ ok: true } | Failure> {
  if (!isValidPin(currentPin) || !isValidPin(newPin)) return { error: "The PIN must be 4 digits.", code: "invalid" };
  try {
    await requireOwner();
    await blinkFetch("/auth/pin/change", { method: "POST", body: { current_pin: currentPin, new_pin: newPin } });
    return { ok: true };
  } catch (e) {
    return failure(e, true);
  }
}

// ─── Forgot PIN ───────────────────────────────────────────────────────
// SMS code to the number saved on the account (`/auth/pin/reset/send`), verify it (`/auth/pin/reset/verify`), then `setupPin` with
// the new PIN within 10 minutes. Failures carry the server's `code` (`phone_unverified`, `pin_reset_locked`, `pin_reset_rate_limited`,
// `pin_reset_required`) and `retryAfter` seconds; the card translates them.

/** Texts a 6-digit code to the owner's phone (60 s between texts, 5 per hour). */
export async function sendPinResetCode(): Promise<{ ok: true } | Failure> {
  try {
    await requireOwner();
    await blinkFetch("/auth/pin/reset/send", { method: "POST" });
    return { ok: true };
  } catch (e) {
    return failure(e, true);
  }
}

/** Checks the SMS code; 5 wrong codes lock the flow for 15 minutes. */
export async function verifyPinResetCode(otp: string): Promise<{ ok: true } | Failure> {
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) return { error: "The code must be 6 digits.", code: "invalid" };
  try {
    await requireOwner();
    await blinkFetch("/auth/pin/reset/verify", { method: "POST", body: { otp } });
    return { ok: true };
  } catch (e) {
    return failure(e, true);
  }
}
