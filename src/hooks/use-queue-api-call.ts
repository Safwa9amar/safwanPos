"use client";

import { useCallback } from "react";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";
import { queueApiCall, type QueueApiCallInput, type QueueApiCallResult } from "@/lib/offline/api-call";

/**
 * `queueApiCall` bound to this till: its database, whether Blink is reachable, who is unlocked, and "send now".
 * `const queueApiCall = useQueueApiCall(); const r = await queueApiCall({ method: "PUT", path: "/pos/settings", body, label, direct, optimistic });`
 */
export function useQueueApiCall(): (input: QueueApiCallInput) => Promise<QueueApiCallResult> {
  const { db, state, syncNow } = useSync();
  const { user } = useAuth();
  const { t } = useTranslation();
  const staffId = user?.staff?.id ?? null;
  const online = state.connectivity !== "offline" && !(typeof navigator !== "undefined" && navigator.onLine === false);
  return useCallback(
    async (input) => {
      const res = await queueApiCall({ db, online, staffId, syncNow }, input);
      return res.status === "failed" && res.code === "offline_blocked" ? { ...res, error: t("offline.blocked.error") } : res;
    },
    [db, online, staffId, syncNow, t]
  );
}
