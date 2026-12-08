"use client";

import { useCallback, useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { saveTillSettings } from "@/app/settings/till/actions";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import { useSync } from "@/context/sync-context";
import { TILL_SNAP_KEY, tillBody, tillPatch } from "@/lib/offline/till-settings-call";
import { normalizeTillSettings, tillSettingsAsRaw, type TillSettings } from "@/lib/till-settings";

/**
 * The till's settings, read from this PC's copy of the store row (`pos_settings`, refreshed by every sync), so they are there
 * offline and for every role. Defaults apply until the first sync.
 */
export function useTillSettings(): TillSettings {
  const { db } = useSync();
  const raw = useLiveQuery(async () => (db ? ((await db.settings.get(db.storeId))?.pos_settings ?? null) : null), [db]);
  return useMemo(() => normalizeTillSettings(raw), [raw]);
}

/**
 * Saves some till settings: `PUT /pos/settings` through the same queue the invoice form uses (online it is sent at once; offline it
 * waits and is sent when Blink is reachable). The change shows on this till at once (the local copy of the store row is updated).
 */
export function useSaveTillSettings() {
  const { db, syncNow } = useSync();
  const queueApiCall = useQueueApiCall();
  return useCallback(
    async (patch: Partial<TillSettings>) => {
      const result = await queueApiCall({
        method: "PUT",
        path: "/pos/settings",
        body: tillBody(patch),
        label: { key: "settings.till.sync_label" },
        direct: () => saveTillSettings(tillBody(patch)),
        optimistic: tillPatch(patch),
        invalidates: [TILL_SNAP_KEY],
        minRole: "perm:settings",
      });
      if (result.status !== "failed" && db) {
        try {
          const row = await db.settings.get(db.storeId);
          if (row) await db.settings.put({ ...row, pos_settings: { ...row.pos_settings, ...tillSettingsAsRaw(patch) } });
          syncNow();
        } catch {
          // The next sync brings the same values.
        }
      }
      return result;
    },
    [queueApiCall, db, syncNow]
  );
}
