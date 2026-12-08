"use server";

import { codeOf } from "@/lib/blink/error-code";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { AuthError, requirePermission } from "@/lib/blink/session";
import type { ApiNotification, ApiNotificationList } from "@/lib/blink/types/store";

// The Blink app's notification endpoints, reached with the POS token (owner / manager).
// Mark read / mark all read reuse `@/app/store/actions` (the bell's).

type Failure = { error: string; code?: string };

function fail(e: unknown): Failure {
  if (e instanceof BlinkApiError) return { error: e.message, code: codeOf(e) };
  if (e instanceof AuthError) return { error: e.message, code: "forbidden" };
  // Next's login / lock redirect must propagate.
  throw e;
}

export interface NotificationPage {
  notifications: ApiNotification[];
  unread: number;
  page: number;
  /** More pages exist after this one. */
  hasMore: boolean;
}

/** One page of the feed (`GET /notifications`), newest first. */
export async function listNotificationPage(page = 1, limit = 30): Promise<NotificationPage | Failure> {
  const p = Math.max(1, Math.floor(page));
  const l = Math.min(50, Math.max(1, Math.floor(limit)));
  try {
    await requirePermission("online_manage");
    const res = await blinkFetch<ApiNotificationList>("/notifications", { query: { page: p, limit: l, filter: "active" } });
    return {
      notifications: res.notifications,
      unread: res.unread_count,
      page: p,
      hasMore: p * l < res.pagination.total,
    };
  } catch (e) {
    return fail(e);
  }
}

/** One notification by id (`GET /notifications/{id}`): 404 once it left the feed. */
export async function getNotificationDetail(id: string): Promise<{ notification: ApiNotification } | Failure> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { error: "Invalid notification.", code: "invalid" };
  try {
    await requirePermission("online_manage");
    return await blinkFetch<{ notification: ApiNotification }>(`/notifications/${id}`);
  } catch (e) {
    return fail(e);
  }
}
