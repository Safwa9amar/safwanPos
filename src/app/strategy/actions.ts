"use server";

import { codeOf } from "@/lib/blink/error-code";
import { revalidatePath } from "next/cache";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { AuthError, requirePermission, requireTenantId } from "@/lib/blink/session";
import type { AiMessage, StrategyData, Suggestion } from "@/lib/strategy";

type Result<T> = ({ ok: true } & T) | { ok: false; error: string; code?: string };

function fail(e: unknown, fallback: string): { ok: false; error: string; code?: string } {
  if (e instanceof AuthError) return { ok: false, error: e.message, code: String(e.status) };
  if (e instanceof BlinkApiError) {
    return { ok: false, error: e.message || fallback, code: codeOf(e) ?? String(e.status) };
  }
  console.error(fallback, e);
  return { ok: false, error: fallback };
}

export async function getStrategy(): Promise<Result<{ strategy: StrategyData }>> {
  try {
    await requirePermission({ all: ["reports", "see_costs"] });
    const store_id = await requireTenantId();
    const strategy = await blinkFetch<StrategyData>("/merchant/strategy", { query: { store_id } });
    return { ok: true, strategy };
  } catch (e) {
    return fail(e, "Failed to load the strategy.");
  }
}

export async function getChatHistory(): Promise<Result<{ messages: AiMessage[] }>> {
  try {
    await requirePermission({ all: ["reports", "see_costs"] });
    const store_id = await requireTenantId();
    const { messages } = await blinkFetch<{ messages: AiMessage[] }>("/merchant/strategy/chat", {
      query: { store_id },
    });
    return { ok: true, messages };
  } catch (e) {
    return fail(e, "Failed to load the conversation.");
  }
}

/** Returns the new user + assistant rows. 400 = the AI provider is unavailable. */
export async function sendChatMessage(message: string): Promise<Result<{ messages: AiMessage[] }>> {
  const text = message.trim().slice(0, 2000);
  if (!text) return { ok: false, error: "Empty message." };
  try {
    await requirePermission({ all: ["reports", "see_costs"] });
    const store_id = await requireTenantId();
    const { messages } = await blinkFetch<{ messages: AiMessage[] }>("/merchant/strategy/chat", {
      method: "POST",
      body: { store_id, message: text },
    });
    return { ok: true, messages };
  } catch (e) {
    return fail(e, "Blink AI is unavailable right now. Try again later.");
  }
}

export async function updateSuggestion(
  id: string,
  status: "applied" | "dismissed" | "new"
): Promise<Result<{ suggestion: Suggestion }>> {
  try {
    await requirePermission({ all: ["reports", "see_costs"] });
    const { suggestion } = await blinkFetch<{ suggestion: Suggestion }>(
      `/merchant/suggestions/${encodeURIComponent(id)}`,
      { method: "PATCH", body: { status } }
    );
    return { ok: true, suggestion };
  } catch (e) {
    return fail(e, "Failed to update the suggestion.");
  }
}

export async function saveWeeklyGoal(goal: number): Promise<Result<{ goal: number }>> {
  if (!Number.isFinite(goal) || goal < 0) return { ok: false, error: "Invalid goal." };
  try {
    await requirePermission({ all: ["reports", "see_costs"] });
    const store_id = await requireTenantId();
    const rounded = Math.round(goal);
    await blinkFetch(`/merchant/stores/${store_id}`, {
      method: "PATCH",
      body: { weekly_goal: rounded },
    });
    revalidatePath("/strategy");
    return { ok: true, goal: rounded };
  } catch (e) {
    return fail(e, "Failed to save the goal.");
  }
}
