"use client";

import { useCallback, useRef } from "react";

import { markAllNotificationsRead, markNotificationRead } from "@/app/store/actions";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import { markAllReadCall, markReadCall } from "@/lib/offline/notification-reads";

/** Mark notifications read, online or offline (queued as `PATCH /notifications/…`). Resolves to false when the server refused. */
export function useNotificationReads() {
  const queueApiCall = useQueueApiCall();
  // `queueApiCall` changes identity (database, connectivity, language): an effect that depends on `markRead` must not read the same
  // notification twice (each read takes one off the unread count). Ids already read from here are skipped; a refusal allows another try.
  const done = useRef(new Set<string>());
  const markRead = useCallback(
    async (id: string) => {
      if (done.current.has(id)) return true;
      done.current.add(id);
      const ok = (await queueApiCall({ ...markReadCall(id), direct: () => markNotificationRead(id) })).status !== "failed";
      if (!ok) done.current.delete(id);
      return ok;
    },
    [queueApiCall]
  );
  const markAllRead = useCallback(async () => (await queueApiCall({ ...markAllReadCall(), direct: () => markAllNotificationsRead() })).status !== "failed", [queueApiCall]);
  return { markRead, markAllRead };
}
