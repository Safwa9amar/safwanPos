"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import { readActingStaff } from "@/lib/offline/acting-staff";
import { PosLocalDb } from "@/lib/offline/db";
import { INITIAL_SYNC_STATE, SyncEngine, runLocked, startSyncLoop, type SyncState } from "@/lib/offline/engine";
import { enqueue as enqueueOp, pendingCount, type EnqueueInput } from "@/lib/offline/outbox";
import { useActor } from "@/hooks/use-permission";
import { canHoldCosts, clearCosts } from "@/lib/offline/costs";
import { setLocallyLocked } from "@/lib/offline/local-lock";
import { mustReauthenticate } from "@/lib/offline/reconcile";
import { httpTransport } from "@/lib/offline/transport";
import { unseenRefusedCount } from "@/lib/offline/till-sales";
import { scrubSnapshots } from "@/lib/offline/snapshots";
import { warmShells } from "@/lib/offline/warm-shells";
import { warmSnapshots } from "@/lib/offline/warm/run";
import { OFFLINE_IDLE, type OfflineView } from "@/lib/offline/offline-state";
import { loadOfflineView } from "@/lib/offline/offline-view-db";
import { getDeviceId } from "@/lib/offline/db";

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
  /** How long this till has been offline and what that means now (banners, pill, blocked screen). */
  offline: OfflineView;
  /** Run one sync round now and report whether Blink could be reached ("Try to sync"). */
  trySync: () => Promise<void>;
  trying: boolean;
  /** The last "Try to sync" finished and Blink still could not be reached. */
  stillOffline: boolean;
}

const SyncContext = createContext<SyncContextValue>({
  state: INITIAL_SYNC_STATE,
  db: null,
  dbError: false,
  refusedCount: 0,
  syncNow: () => {},
  enqueue: async () => {},
  offline: OFFLINE_IDLE,
  trySync: async () => {},
  trying: false,
  stillOffline: false,
});

export const useSync = () => useContext(SyncContext);

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { user, sessionStaffId } = useAuth();
  const storeId = user?.storeId ?? null;
  const { toast } = useToast();
  const { t, i18n } = useTranslation();
  const [state, setState] = useState<SyncState>(INITIAL_SYNC_STATE);
  const [db, setDb] = useState<PosLocalDb | null>(null);
  const [dbError, setDbError] = useState(false);
  const router = useRouter();
  const live = useRef<{ engine: SyncEngine; kick: () => void } | null>(null);
  const [offlineState, setOffline] = useState<OfflineView>(OFFLINE_IDLE);
  const [trying, setTrying] = useState(false);
  const [stillOffline, setStillOffline] = useState(false);
  const [tick, setTick] = useState(0);
  const language = useRef(i18n.language);
  useEffect(() => {
    language.current = i18n.language;
  }, [i18n.language]);
  // Cost data (buy prices, batches) lives on this PC only while the owner or a manager is acting.
  // "Acting" = who is at the till, role AND stored permissions: a cashier granted `see_costs` keeps them, a manager denied them loses them.
  const actor = useActor();
  const costsAllowed = useRef(false);
  useEffect(() => {
    costsAllowed.current = canHoldCosts(actor);
  }, [actor]);

  // Someone without `see_costs` took over (online unlock, the offline PIN, or the owner changed their permissions): take the costs off this PC now.
  useEffect(() => {
    if (db && actor && !canHoldCosts(actor)) void clearCosts(db);
  }, [db, actor]);

  // Page snapshots above the acting role (owner-only figures) go the same way, at the same moment. Only for a known role:
  // while the session is still being restored (no user yet) nothing is deleted.
  const posRole = actor;
  useEffect(() => {
    if (db && posRole) void scrubSnapshots(db, posRole).catch(() => undefined);
  }, [db, posRole]);

  useEffect(() => {
    if (!storeId) return;
    if (typeof indexedDB === "undefined") {
      setDbError(true);
      return;
    }
    setDbError(false);
    const local = new PosLocalDb(storeId);
    let closed = false;
    const engine = new SyncEngine(local, httpTransport(), { lang: () => language.current.slice(0, 2), canHoldCosts: () => costsAllowed.current });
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

  // The local database cannot be used (private window, blocked storage): the sync loop never runs, so connectivity would stay "unknown"
  // for good and every online-only screen (backup, account deletion, PIN, AI chat, report generation, staff edits) would stay disabled
  // although none of them needs local storage. Follow the browser's own online / offline flag instead.
  useEffect(() => {
    if (!dbError) return;
    const apply = () => setState({ ...INITIAL_SYNC_STATE, connectivity: typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "online" });
    apply();
    window.addEventListener("online", apply);
    window.addEventListener("offline", apply);
    return () => {
      window.removeEventListener("online", apply);
      window.removeEventListener("offline", apply);
    };
  }, [dbError]);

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

  // Once per app start, after a sync has succeeded: fetch the thin pages so their shells are cached, then save the default view of
  // every page the acting role may open (snapshots), while there is still internet. Both run when the browser is idle, only for what the
  // acting role may open, and stop at once when the connection drops or the role changes (they start again on the next change of either).
  const warmed = useRef<string | null>(null);
  const liveRef = useRef({ connectivity: state.connectivity, posRole, db });
  useEffect(() => {
    liveRef.current = { connectivity: state.connectivity, posRole, db };
  });
  useEffect(() => {
    if (!storeId || !db || !posRole || warmed.current === storeId || state.connectivity !== "online" || !state.lastSyncAt) return;
    warmed.current = storeId;
    const role = posRole;
    const stillOk = () => liveRef.current.connectivity === "online" && liveRef.current.posRole === role && liveRef.current.db === db;
    void (async () => {
      let interrupted: boolean;
      try {
        await warmShells(undefined, undefined, { idle: true, role, shouldContinue: stillOk });
        if (!stillOk()) interrupted = true;
        else {
          const { allWarmers } = await import("@/lib/offline/warm");
          const res = await warmSnapshots(db, role, { warmers: allWarmers(), idle: true, shouldContinue: stillOk });
          interrupted = res.stopped;
        }
      } catch {
        interrupted = true;
      }
      // Cut short: try again from the start when the connection / role is back (saved pages are skipped by their age).
      if (interrupted && warmed.current === storeId) warmed.current = null;
    })();
  }, [storeId, db, posRole, state.connectivity, state.lastSyncAt]);

  const trySync = useCallback(async () => {
    const l = live.current;
    if (!l || !storeId) return;
    setTrying(true);
    setStillOffline(false);
    try {
      const r = await runLocked(l.engine, `blink-pos-sync:${storeId}`, typeof navigator !== "undefined" ? (navigator.locks as never) : undefined);
      setStillOffline(r.state.connectivity === "offline");
    } finally {
      setTrying(false);
      setTick((n) => n + 1);
    }
  }, [storeId]);

  const syncNow = useCallback(() => live.current?.kick(), []);

  const enqueue = useCallback(
    async (input: EnqueueInput) => {
      if (!db || !live.current) throw new Error("The local database is not ready.");
      try {
        await enqueueOp(db, input);
      } finally {
        // A refused (blocked) enqueue still may have moved the clock reading: show the phase as it is now.
        setTick((n) => n + 1);
      }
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

  // The offline view: recomputed every minute, after each sync round, and after a record is queued.
  const online = shown.connectivity === "online";
  const offline = db ? offlineState : OFFLINE_IDLE;
  useEffect(() => {
    if (!db) return;
    let cancelled = false;
    void loadOfflineView(db, online)
      .then((v) => !cancelled && setOffline(v))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [db, online, tick, state.lastSyncAt, shown.pending]);
  useEffect(() => {
    if (!db) return;
    const id = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, [db]);

  // Closing the window: tell Blink at once. Only a till with nothing waiting says "closing" (a clean close);
  // otherwise Blink gets the real waiting count and keeps watching.
  const closing = useRef<{ deviceId: string | null; pending: number }>({ deviceId: null, pending: 0 });
  useEffect(() => {
    closing.current.pending = shown.pending;
  }, [shown.pending]);
  useEffect(() => {
    if (!db) return;
    let alive = true;
    void getDeviceId(db).then((id) => alive && (closing.current.deviceId = id)).catch(() => undefined);
    return () => {
      alive = false;
      closing.current.deviceId = null;
    };
  }, [db]);
  useEffect(() => {
    const onHide = () => {
      const { deviceId, pending } = closing.current;
      if (!deviceId || typeof navigator === "undefined" || !navigator.sendBeacon) return;
      const body = JSON.stringify({ device_id: deviceId, pending, ...(pending === 0 ? { closing: true } : {}), lang: language.current.slice(0, 2) });
      navigator.sendBeacon("/sync-api/beat", new Blob([body], { type: "application/json" }));
    };
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  return <SyncContext.Provider value={{ state: shown, db, dbError, refusedCount, syncNow, enqueue, offline, trySync, trying, stillOffline }}>{children}</SyncContext.Provider>;
}
