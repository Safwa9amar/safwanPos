"use server";

import { codeOf } from "@/lib/blink/error-code";
import { revalidatePath } from "next/cache";

import { blinkFetch } from "@/lib/blink/client";
import { apiMessage } from "@/lib/blink/finance";
import { AuthError, getSession, requirePosRole } from "@/lib/blink/session";
import type { ApiSettings } from "@/lib/blink/types/settings";
import { normalizeTillSettings, type TillSettings } from "@/lib/till-settings";

/** `GET /pos/settings` -> the till's own keys (defaults filled in). */
export async function getTillSettings(): Promise<{ settings?: TillSettings; error?: string; code?: string }> {
    const session = await getSession();
    if (!session) {
        return { error: "You are not signed in." };
    }

    try {
        const out = await blinkFetch<ApiSettings>("/pos/settings");
        return { settings: normalizeTillSettings(out.settings as Record<string, unknown>) };
    } catch (error) {
        return { error: apiMessage(error, "Could not load the till settings."), code: codeOf(error) };
    }
}

/** `PUT /pos/settings` with only the till keys given (the server merges them into the store's settings). Owner / manager only. */
export async function saveTillSettings(body: Record<string, unknown>): Promise<{ settings?: TillSettings; error?: string; code?: string }> {
    const session = await getSession();
    if (!session) {
        return { error: "You are not signed in." };
    }

    try {
        await requirePosRole("owner", "manager");
        const out = await blinkFetch<ApiSettings>("/pos/settings", { method: "PUT", body });
        revalidatePath("/settings/till");
        return { settings: normalizeTillSettings(out.settings as Record<string, unknown>) };
    } catch (error) {
        if (error instanceof AuthError) return { error: error.message, code: "forbidden" };
        return { error: apiMessage(error, "Failed to save the till settings."), code: codeOf(error) };
    }
}
