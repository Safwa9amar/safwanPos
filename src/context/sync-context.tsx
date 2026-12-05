"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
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
import { unseenRefusedCount } from "@/lib/offline/till-sales";
import { warmShells } from "@/lib/offline/warm-shells";

interface SyncContextValue {
  state: SyncState;
  /** The local database of the signed-in store; null while signed out. */
  db: PosLocalDb | null;
  syncNow: () => void;
  /** True when this browser cannot keep the till's data (no IndexedDB, or opening it failed). */
  dbError: boolean;
  /** Refused records the cashier has not seen yet (the header shows a problem until then). */
  refusedCount: number;
  /** Queue a change and start sending it. The only way screens write once they are offline-capable. */
  enqueue: (input: EnqueueInput) => Promise<void>;
}

const SyncContext = createContext<SyncContextValue>({
  state: INITIAL_SYNC_STATE,
  db: null,
  dbError: false,
  refusedCount: 0,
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
  const [dbError, setDbError] = useState(false);
  const router = useRouter();
  const live = useRef<{ engine: SyncEngine; kick: () => void } | null>(null);

  useEffect(() => {
    if (!storeId) return;
    if (typeof indexedDB === "undefined") {
      setDbError(true);
      return;
    }
    setDbError(false);
    const local = new PosLocalDb(storeId);
    let closed = false;
    const engine = new SyncEngine(local, httpTransport());
    const unsubscribe = engine.subscribe(setState);
    const loop = startSyncLoop(engine, `blink-pos-sync:${storeId}`);
    live.current = { engine, kick: loop.kick };
    // Opening fails when the browser blocks storage (private window, disk full, corrupted database).
    local.open().catch((e) => {
      if (closed) return;
      console.error("[sync] cannot open the local database", e);
      loop.stop();
      unsubscribe();
      live.current = null;
      setDb(null);
      setDbError(true);
    });
    setDb(local);
    // Ask the browser not to evict this till's data when the disk is low.
    void navigator.storage?.persist?.().catch(() => false);
    return () => {
      closed = true;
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

  // Say it once when the server refuses a record: the till already took its effect back.
  const refusedBefore = useRef(0);
  useEffect(() => {
    if (state.refusedTotal > refusedBefore.current) {
      toast({ variant: "destructive", title: t("sync.toast.refused_title"), description: t("sync.toast.refused_body") });
    }
    refusedBefore.current = state.refusedTotal;
  }, [state.refusedTotal, toast, t]);

  // Back online after someone unlocked the till offline: one PIN, so the server session matches.
  useEffect(() => {
    if (!storeId) return;
    if (!mustReauthenticate({ connectivity: state.connectivity, sessionStaffId, acting: readActingStaff(storeId) })) return;
    setLocallyLocked(true);
    // The Next router, not a hard navigation: this can fire in the middle of a sale.
    if (window.location.pathname !== "/lock") router.replace("/lock");
  }, [state.connectivity, sessionStaffId, storeId, router]);

  // Once per app start, after a sync has succeeded, fetch the thin pages so their shells are cached
  // while there is still internet (an item page is served from the one shell of its kind).
  const warmed = useRef(false);
  useEffect(() => {
    if (warmed.current || state.connectivity !== "online" || !state.lastSyncAt) return;
    warmed.current = true;
    void warmShells();
  }, [state.connectivity, state.lastSyncAt]);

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

  const refusedCount = useLiveQuery(async () => (db ? unseenRefusedCount(db) : 0), [db]) ?? 0;

  return <SyncContext.Provider value={{ state: shown, db, dbError, refusedCount, syncNow, enqueue }}>{children}</SyncContext.Provider>;
}
