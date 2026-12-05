"use server";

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
export async function getReviewItems(): Promise<{ items: ReviewItem[]; error?: undefined } | { error: string; items?: undefined }> {
  if (!(await getSession())) return { error: "unauthenticated" };
  try {
    const res = await blinkFetch<{ issues: ApiIssue[] }>("/pos/sync/issues", { query: { status: "open", limit: 200 } });
    return {
      items: res.issues.map((i) => ({ id: i.id, kind: i.kind, severity: i.severity, details: i.details, createdAt: i.created_at, tillName: i.till_name, occurredAt: i.occurred_at, staffName: i.staff_name })),
    };
  } catch {
    return { error: "failed" };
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
