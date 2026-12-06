"use server";

import { codeOf } from "@/lib/blink/error-code";
import { getSession } from "@/lib/auth";
import { blinkFetch } from "@/lib/blink/client";

export interface ReviewItem {
  id: string;
  kind: string;
  severity: "info" | "review" | "rejected";
  details: Record<string, unknown>;
  createdAt: string;
  tillName: string | null;
  occurredAt: string | null;
  staffName: string | null;
}

interface ApiIssue {
  id: string;
  kind: string;
  severity: ReviewItem["severity"];
  details: Record<string, unknown>;
  created_at: string;
  till_name: string | null;
  occurred_at: string | null;
  staff_name: string | null;
}

/** Open review items (owner / manager). `error` when offline or not allowed. */
export async function getReviewItems(): Promise<{ items: ReviewItem[]; error?: undefined; code?: undefined } | { error: string; code?: string; items?: undefined }> {
  if (!(await getSession())) return { error: "unauthenticated" };
  try {
    const res = await blinkFetch<{ issues: ApiIssue[] }>("/pos/sync/issues", { query: { status: "open", limit: 200 } });
    return {
      items: res.issues.map((i) => ({ id: i.id, kind: i.kind, severity: i.severity, details: i.details, createdAt: i.created_at, tillName: i.till_name, occurredAt: i.occurred_at, staffName: i.staff_name })),
    };
  } catch (e) {
    return { error: "failed", code: codeOf(e) };
  }
}

export async function resolveReviewItem(id: string): Promise<{ success: boolean }> {
  if (!(await getSession())) return { success: false };
  try {
    await blinkFetch(`/pos/sync/issues/${encodeURIComponent(id)}/resolve`, { method: "POST" });
    return { success: true };
  } catch {
    return { success: false };
  }
}

/**
 * "Keep mine" for an edit the till made to a product or supplier that clashed: the server applies the values
 * the till typed over its own and resolves the item itself (so nothing more to resolve afterwards).
 */
export async function keepMineReviewItem(id: string): Promise<{ success: boolean; error?: string }> {
  if (!(await getSession())) return { success: false, error: "unauthenticated" };
  try {
    await blinkFetch(`/pos/sync/issues/${encodeURIComponent(id)}/keep-mine`, { method: "POST" });
    return { success: true };
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : "failed" };
  }
}
