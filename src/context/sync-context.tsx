"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { readActingStaff } from "@/lib/offline/acting-staff";
import { PosLocalDb } from "@/lib/offline/db";
import { INITIAL_SYNC_STATE, SyncEngine, startSyncLoop, type SyncState } from "@/lib/offline/engine";
import { enqueue as enqueueOp, pendingCount, type EnqueueInput } from "@/lib/offline/outbox";
import { setLocallyLocked } from "@/lib/offline/local-lock";
import { mustReauthenticate } from "@/lib/offline/reconcile";
import { httpTransport } from "@/lib/offline/transport";

interface SyncContextValue {
  state: SyncState;
  /** The local database of the signed-in store; null while signed out. */
  db: PosLocalDb | null;
  syncNow: () => void;
  /** Queue a change and start sending it. The only way screens write once they are offline-capable. */
  enqueue: (input: EnqueueInput) => Promise<void>;
}

const SyncContext = createContext<SyncContextValue>({
  state: INITIAL_SYNC_STATE,
  db: null,
  syncNow: () => {},
  enqueue: async () => {},
});

export const useSync = () => useContext(SyncContext);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { user, sessionStaffId } = useAuth();
  const storeId = user?.storeId ?? null;
  const { toast } = useToast();
  const { t } = useTranslation();
  const [state, setState] = useState<SyncState>(INITIAL_SYNC_STATE);
  const [db, setDb] = useState<PosLocalDb | null>(null);
  const live = useRef<{ engine: SyncEngine; kick: () => void } | null>(null);

  useEffect(() => {
    if (!storeId || typeof indexedDB === "undefined") return;
    const local = new PosLocalDb(storeId);
    const engine = new SyncEngine(local, httpTransport());
    const unsubscribe = engine.subscribe(setState);
    const loop = startSyncLoop(engine, `blink-pos-sync:${storeId}`);
    live.current = { engine, kick: loop.kick };
    setDb(local);
    // Ask the browser not to evict this till's data when the disk is low.
    void navigator.storage?.persist?.().catch(() => false);
    return () => {
      loop.stop();
      unsubscribe();
      live.current = null;
      setDb(null);
      setState(INITIAL_SYNC_STATE);
      local.close();
    };
  }, [storeId]);

  // Say it once when the connection drops or returns (not on the first check after opening the app).
  const previous = useRef<SyncState["connectivity"]>("unknown");
  useEffect(() => {
    const before = previous.current;
    previous.current = state.connectivity;
    if (before === "online" && state.connectivity === "offline") {
      toast({ title: t("sync.toast.offline_title"), description: t("sync.toast.offline_body") });
    } else if (before === "offline" && state.connectivity === "online") {
      toast({
        title: t("sync.toast.online_title"),
        description: state.pending > 0 ? t("sync.toast.online_body_waiting", { count: state.pending }) : t("sync.toast.online_body_none"),
      });
    }
  }, [state.connectivity, state.pending, toast, t]);

  // Back online after someone unlocked the till offline: one PIN, so the server session matches.
  useEffect(() => {
    if (!storeId) return;
    if (!mustReauthenticate({ connectivity: state.connectivity, sessionStaffId, acting: readActingStaff(storeId) })) return;
    setLocallyLocked(true);
    if (window.location.pathname !== "/lock") window.location.assign("/lock");
  }, [state.connectivity, sessionStaffId, storeId]);

  const syncNow = useCallback(() => live.current?.kick(), []);

  const enqueue = useCallback(
    async (input: EnqueueInput) => {
      if (!db || !live.current) throw new Error("The local database is not ready.");
      await enqueueOp(db, input);
      await live.current.engine.refreshPending();
      live.current.kick();
    },
    [db]
  );

  // The waiting count comes from the local database itself, so every open tab shows the same number
  // (only one tab syncs at a time; the others would otherwise keep a stale count).
  const livePending = useLiveQuery(async () => (db ? pendingCount(db) : undefined), [db]);
  const shown = livePending === undefined || livePending === state.pending ? state : { ...state, pending: livePending };

  return <SyncContext.Provider value={{ state: shown, db, syncNow, enqueue }}>{children}</SyncContext.Provider>;
}
