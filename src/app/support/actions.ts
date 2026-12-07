"use server";

import { codeOf } from "@/lib/blink/error-code";
import { blinkFetch } from "@/lib/blink/client";
import { apiMessage } from "@/lib/blink/finance";
import { AuthError, getSession, requirePosRole } from "@/lib/blink/session";
import type { ChatMessageRow, ChatStatus } from "@/lib/support-chat";

/**
 * Support chat (`/support-chat/*`): the owner's own conversation with Blink support, the same thread the Blink app shows for the
 * merchant. Owner only (the server refuses till staff too). Nothing here is queued: it needs the internet.
 */

export type SupportResult<T extends object = object> = ({ ok: true } & T) | { ok: false; code: string; error: string };

export interface SupportConversation {
  id: string;
  status: ChatStatus;
  assigned_agent_id: string | null;
  csat_rating: number | null;
}

const fail = (error: unknown, fallback: string): { ok: false; code: string; error: string } => {
  if (error instanceof AuthError) return { ok: false, code: "forbidden", error: error.message };
  return { ok: false, code: codeOf(error) ?? "failed", error: apiMessage(error, fallback) };
};

/** Signed in as the owner, or the failure to return. */
async function owner(): Promise<{ ok: false; code: string; error: string } | null> {
  if (!(await getSession())) return { ok: false, code: "unauthorized", error: "You are not signed in." };
  try {
    await requirePosRole();
    return null;
  } catch (error) {
    return fail(error, "You do not have permission to perform this action.");
  }
}

/** Get-or-create the owner's conversation (the merchant thread) with its latest messages. */
export async function openSupportConversation(locale: string): Promise<SupportResult<{ conversation: SupportConversation; messages: ChatMessageRow[] }>> {
  const denied = await owner();
  if (denied) return denied;
  try {
    const out = await blinkFetch<{ conversation: SupportConversation; messages: ChatMessageRow[] }>("/support-chat/conversations", { method: "POST", body: { locale } });
    return { ok: true, conversation: out.conversation, messages: out.messages ?? [] };
  } catch (error) {
    return fail(error, "Could not open the support chat.");
  }
}

/** What is new since `after` (a message id), with the chat's current status. Without `after`: the oldest page of the thread. */
export async function pollSupportMessages(conversationId: string, after: string | null): Promise<SupportResult<{ messages: ChatMessageRow[]; status: ChatStatus; assignedAgentId: string | null }>> {
  const denied = await owner();
  if (denied) return denied;
  try {
    const out = await blinkFetch<{ messages: ChatMessageRow[]; status?: ChatStatus; assigned_agent_id?: string | null }>(`/support-chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
      query: { after: after ?? undefined, limit: 100 },
    });
    return { ok: true, messages: out.messages ?? [], status: out.status ?? "bot", assignedAgentId: out.assigned_agent_id ?? null };
  } catch (error) {
    return fail(error, "Could not read the support chat.");
  }
}

export async function sendSupportMessage(conversationId: string, body: string, context?: Record<string, string>): Promise<SupportResult<{ message: ChatMessageRow }>> {
  const denied = await owner();
  if (denied) return denied;
  try {
    const out = await blinkFetch<{ message: ChatMessageRow }>(`/support-chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: "POST",
      body: { body, ...(context ? { context } : {}) },
    });
    return { ok: true, message: out.message };
  } catch (error) {
    return fail(error, "Could not send the message.");
  }
}

export async function escalateSupportConversation(conversationId: string): Promise<SupportResult> {
  const denied = await owner();
  if (denied) return denied;
  try {
    await blinkFetch(`/support-chat/conversations/${encodeURIComponent(conversationId)}/escalate`, { method: "POST", body: {} });
    return { ok: true };
  } catch (error) {
    return fail(error, "Could not reach a support agent.");
  }
}

export async function rateSupportConversation(conversationId: string, rating: number, comment?: string): Promise<SupportResult> {
  const denied = await owner();
  if (denied) return denied;
  try {
    await blinkFetch(`/support-chat/conversations/${encodeURIComponent(conversationId)}/rate`, {
      method: "POST",
      body: { rating, ...(comment?.trim() ? { comment: comment.trim().slice(0, 500) } : {}) },
    });
    return { ok: true };
  } catch (error) {
    return fail(error, "Could not send the rating.");
  }
}
