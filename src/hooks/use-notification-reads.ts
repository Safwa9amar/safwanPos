"use client";

import { useCallback } from "react";

import { markAllNotificationsRead, markNotificationRead } from "@/app/store/actions";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import { markAllReadCall, markReadCall } from "@/lib/offline/notification-reads";

/** Mark notifications read, online or offline (queued as `PATCH /notifications/…`). Resolves to false when the server refused. */
export function useNotificationReads() {
  const queueApiCall = useQueueApiCall();
  const markRead = useCallback(async (id: string) => (await queueApiCall({ ...markReadCall(id), direct: () => markNotificationRead(id) })).status !== "failed", [queueApiCall]);
  const markAllRead = useCallback(async () => (await queueApiCall({ ...markAllReadCall(), direct: () => markAllNotificationsRead() })).status !== "failed", [queueApiCall]);
  return { markRead, markAllRead };
}
