"use client";

import { useCallback, useState } from "react";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { downloadTextFile } from "@/lib/offline/download-file";
import { getDeviceId } from "@/lib/offline/db";
import { RESCUE_CHUNK_OPS, buildRescueBody, parseRescueFile, rescueFileName, uploadRescue, type RescueTotals } from "@/lib/offline/rescue-format";
import { buildLocalRescue } from "@/lib/offline/rescue-local";
import { RescueError, sendRescueSlice } from "@/lib/offline/rescue-transport";

/** Download this till's rescue file, and (owner / manager) upload one made by another till. */
export function useRescue() {
  const { db } = useSync();
  const { user } = useAuth();
  const [rescuing, setRescuing] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [errorReason, setErrorReason] = useState<string | null>(null);
  const [totals, setTotals] = useState<RescueTotals | null>(null);

  const download = useCallback(async () => {
    if (!db) return;
    setRescuing(true);
    try {
      const file = await buildLocalRescue(db);
      downloadTextFile(rescueFileName(file), JSON.stringify(file));
    } finally {
      setRescuing(false);
    }
  }, [db]);

  const upload = useCallback(
    async (picked: File) => {
      if (!db || !user) return;
      setErrorReason(null);
      setTotals(null);
      const parsed = parseRescueFile(await picked.text(), user.storeId);
      if (!parsed.ok) {
        setErrorReason(parsed.reason);
        return;
      }
      const { file } = parsed;
      const fileId = crypto.randomUUID();
      const uploaderDeviceId = await getDeviceId(db);
      setProgress([0, file.ops.length]);
      try {
        setTotals(
          await uploadRescue(
            file,
            (ops) => sendRescueSlice(buildRescueBody(file, ops, { fileId, uploaderDeviceId })),
            (done, total) => setProgress([done, total]),
            RESCUE_CHUNK_OPS
          )
        );
      } catch (e) {
        setErrorReason(e instanceof RescueError ? e.reason : "server");
      } finally {
        setProgress(null);
      }
    },
    [db, user]
  );

  return { download, rescuing, upload, progress, errorReason, totals };
}
