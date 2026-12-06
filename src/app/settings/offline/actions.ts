"use server";

import { codeOf } from "@/lib/blink/error-code";
import { revalidatePath } from "next/cache";

import { blinkFetch } from "@/lib/blink/client";
import { apiMessage } from "@/lib/blink/finance";
import { AuthError, getSession, requirePosRole } from "@/lib/blink/session";
import { hasOfflineLimitsErrors, validateOfflineLimits, type OfflineSettings } from "@/lib/offline/offline-limits";

/** `GET /pos/settings/offline`: the hours without internet after which a till warns, and after which it stops selling. */
export async function getOfflineSettings(): Promise<{ settings?: OfflineSettings; error?: string; code?: string }> {
    const session = await getSession();
    if (!session) {
        return { error: "You are not signed in." };
    }

    try {
        return { settings: await blinkFetch<OfflineSettings>("/pos/settings/offline") };
    } catch (error) {
        return { error: apiMessage(error, "Could not load the offline settings."), code: codeOf(error) };
    }
}

/**
 * `PUT /pos/settings/offline` with `{ warn_h, block_h }`, or `{ reset: true }` to go back to the defaults.
 * Owner / manager only (the server checks it again).
 */
export async function saveOfflineSettings(input: { warn_h: number; block_h: number } | { reset: true }): Promise<{ settings?: OfflineSettings; error?: string; code?: string }> {
    const session = await getSession();
    if (!session) {
        return { error: "You are not signed in." };
    }

    if (!("reset" in input)) {
        if (hasOfflineLimitsErrors(validateOfflineLimits(input.warn_h, input.block_h))) {
            return { error: "These hours are not valid.", code: "invalid_offline_limits" };
        }
    }

    try {
        await requirePosRole("owner", "manager");
        const body = "reset" in input ? { reset: true } : { warn_h: input.warn_h, block_h: input.block_h };
        const settings = await blinkFetch<OfflineSettings>("/pos/settings/offline", { method: "PUT", body });
        revalidatePath("/settings/offline");
        return { settings };
    } catch (error) {
        if (error instanceof AuthError) return { error: error.message, code: "forbidden" };
        return { error: apiMessage(error, "Failed to save the offline settings."), code: codeOf(error) };
    }
}
