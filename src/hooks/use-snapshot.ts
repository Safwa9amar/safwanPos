"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import type { PosLocalDb } from "@/lib/offline/db";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { whenIdle } from "@/lib/offline/idle";
import { canSee, type Access } from "@/lib/offline/roles";
import { SLOW_FETCH_MS, fromCacheOf, pickShown } from "@/lib/offline/snapshot-display";
import { isNetworkError, pendingPatches, prefetchItems, putSnapshot, readSnapshotView, type PrefetchEntry } from "@/lib/offline/snapshots";

export interface UseSnapshotOptions<T> {
  /** Who may see this data (default "admin" = owner + manager: the safe choice). See the minRole table in docs/offline-page-recipe.md. */
  minRole?: Access;
  /** false = do nothing (no fetch, nothing shown). */
  enabled?: boolean;
  /** After a successful fetch: item snapshots to store from this answer (see `prefetchItems`). */
  prefetch?: (data: T) => PrefetchEntry[];
  /**
   * What to STORE of the fetched answer, when it is not the same thing (a copy that would be too big for the 2 MB guard is cut down to its newest part).
   * The page keeps showing the full answer while online; offline it shows what was stored.
   */
  forStorage?: (data: T) => unknown;
}

export interface UseSnapshotResult<T> {
  /** The stored value (with changes still waiting to be sent on top), or null. */
  data: T | null;
  /** ISO time the server answered for the value shown. */
  savedAt: string | null;
  /**
   * The value shown is a saved copy because the fresh answer is not available: offline, the fetch failed, or it is taking
   * longer than ~1.5 s. NOT true while an online fetch is just starting (no flashing "saved on this PC" note on every page open).
   */
  fromCache: boolean;
  /** Nothing to show yet: reading storage, or the first fetch is running and nothing is stored. */
  loading: boolean;
  /** Offline (or failed) and nothing was ever stored for this key: show "not saved on this PC yet". */
  notSaved: boolean;
  /** A non-network failure of the last fetch (the server said no); stored data, if any, is still returned. */
  error: string | null;
  /** Fetch now (the page's refresh button / after an action). */
  refresh: () => Promise<void>;
}

/**
 * The read side of an offline page. Stale-while-revalidate: stored data shows at once; online, `fetcher()` (a server action
 * or any async function returning serialisable data) runs in the background and its answer replaces the stored one; when the
 * connection returns it runs again; when a queued write marks the key stale it runs again. Offline, or when the fetch fails
 * for a network reason, the stored value is served with `fromCache: true`. Never throws to the page.
 *
 * `key` null = not ready yet (an item page waiting for its id). Build keys with `snapKey`. The fetcher must throw on failure:
 * wrap actions that return `{ error }` with `ensureOk` (from `@/lib/offline/snapshots`).
 */
/**
 * Background item fetches after a list answered: wait for an idle moment (only when requests are needed), then store them, a few at a
 * time. Dropped when the page goes away, the key changes (a newer token), the till goes offline or the role changes.
 */
async function startPrefetch(
  target: PosLocalDb,
  entries: PrefetchEntry[],
  minRole: Access,
  ctl: { alive: { current: boolean }; token: { current: number }; live: { current: { online: boolean; role: string | null } } }
): Promise<void> {
  const token = ++ctl.token.current;
  if (entries.some((e) => e.data === undefined && e.load)) await whenIdle(3_000);
  const ok = () => ctl.alive.current && token === ctl.token.current && ctl.live.current.online && canSee(ctl.live.current.role, minRole);
  if (!ok()) return;
  await prefetchItems(target, entries, { minRole, shouldContinue: ok }).catch(() => undefined);
}

export function useSnapshot<T>(key: string | null, fetcher: () => Promise<T>, opts: UseSnapshotOptions<T> = {}): UseSnapshotResult<T> {
  const { db, state } = useSync();
  const { user } = useAuth();
  const role = user?.posRole ?? null;
  const access = opts.minRole ?? "admin";
  const enabled = (opts.enabled ?? true) && !!key;
  const allowed = canSee(role, access);
  const online = state.connectivity !== "offline" && !(typeof navigator !== "undefined" && navigator.onLine === false);

  const fetcherRef = useRef(fetcher);
  const prefetchRef = useRef(opts.prefetch);
  const forStorageRef = useRef(opts.forStorage);
  // Read at the END of a fetch, not captured when it started: the database may open, and the role may change, while it runs.
  const live = useRef({ db, role, online, access });
  useEffect(() => {
    fetcherRef.current = fetcher;
    prefetchRef.current = opts.prefetch;
    forStorageRef.current = opts.forStorage;
    live.current = { db, role, online, access };
  });
  const accessKey = typeof access === "string" ? access : access.join(",");

  const view = useLiveQuery(async () => (db && key ? ((await readSnapshotView<T>(db, key, role)) ?? null) : null), [db, key, role]);
  const patches = useLiveQuery(async () => (db ? await pendingPatches(db) : []), [db]);

  // This mount's own picture: the last fetch result (also used when the browser cannot store it), and how the last fetch ended.
  const [mem, setMem] = useState<{ key: string | null; data: T | null; at: string | null; persisted: boolean }>({ key: null, data: null, at: null, persisted: false });
  const [outcome, setOutcome] = useState<{ key: string | null; ok: boolean }>({ key: null, ok: false });
  const [fetching, setFetching] = useState(false);
  const [slow, setSlow] = useState(false);
  const [failure, setFailure] = useState<{ key: string | null; message: string } | null>(null);
  const runId = useRef(0);
  const inflight = useRef<string | null>(null);
  /** A stale mark arrived while a fetch was running: that fetch may predate the change, so fetch once more when it ends. */
  const rerunWanted = useRef(false);
  const reruns = useRef<{ key: string | null; n: number }>({ key: null, n: 0 });
  const alive = useRef(true);
  const prefetchToken = useRef(0);
  const runRef = useRef<(fromStale?: boolean) => Promise<void>>(async () => {});
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not a DOM node
      prefetchToken.current++;
    };
  }, []);

  const run = useCallback(
    async (fromStale = false) => {
      if (!enabled || !key || !allowed) return;
      if (inflight.current === key) {
        if (fromStale) rerunWanted.current = true;
        return;
      }
      inflight.current = key;
      const id = ++runId.current;
      setFetching(true);
      const startedAt = new Date();
      let again = false;
      try {
        const data = await fetcherRef.current();
        if (id !== runId.current) return;
        let persisted = false;
        let keepMem = true;
        const now = live.current;
        if (now.db && canSee(now.role, now.access)) {
          try {
            const toStore = forStorageRef.current ? forStorageRef.current(data) : data;
            const res = await putSnapshot(now.db, key, toStore, { minRole: now.access, startedAt });
            // A cut-down copy is not what the page shows while online: keep the full answer on screen.
            persisted = res.stored && toStore === data;
            // A change was made while this ran: the stored row has it baked in and is newer than this answer. Keep it, fetch again.
            if (!res.stored && res.reason === "superseded") {
              keepMem = false;
              again = true;
            }
            if (res.stored) {
              const entries = prefetchRef.current?.(data);
              if (entries?.length) void startPrefetch(now.db, entries, now.access, { alive, token: prefetchToken, live });
              // Stale again already (marked after this fetch began, e.g. by a call that settled meanwhile)? Then fetch once more.
              if ((await now.db.snapshots.get(key))?.staleAt) again = true;
            }
          } catch {
            // The browser could not keep it (disk full / database closing): the page shows the fetched value, which beats any older stored copy.
            persisted = false;
          }
        }
        if (id !== runId.current) return;
        setOutcome({ key, ok: true });
        setFailure(null);
        setMem(keepMem ? { key, data, at: startedAt.toISOString(), persisted } : (m) => (m.key === key ? { key: null, data: null, at: null, persisted: false } : m));
      } catch (e) {
        if (id !== runId.current) return;
        setOutcome({ key, ok: false });
        if (!isNetworkError(e)) setFailure({ key, message: e instanceof Error ? e.message : String(e) });
      } finally {
        if (inflight.current === key) inflight.current = null;
        if (id === runId.current) setFetching(false);
        if (rerunWanted.current) {
          rerunWanted.current = false;
          again = true;
        }
        if (reruns.current.key !== key) reruns.current = { key, n: 0 };
        if (again && alive.current && reruns.current.n < 3) {
          reruns.current.n++;
          void runRef.current();
        } else if (!again && reruns.current.key === key) {
          reruns.current.n = 0;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, key, enabled, allowed, accessKey]
  );
  useEffect(() => {
    runRef.current = run;
  });

  // Fetch when the key / database / role is ready and whenever the connection comes back.
  useEffect(() => {
    // The fetch is an external-system sync (network); its state updates happen after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (online) void run();
  }, [online, run]);

  // A queued write (or an applied one) marked it stale: fetch again as soon as we can. Keyed on WHEN it was marked, so a mark that
  // arrives while a fetch is running (the connection returned, the engine pushed, the call settled) still gets its own fetch.
  const staleAt = view?.staleAt ?? null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (staleAt && online) void run(true);
  }, [staleAt, online, run]);

  // "Slow" = the fetch has been running for a while: only then does a page that shows a saved copy say so.
  useEffect(() => {
    if (!fetching || !online) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), SLOW_FETCH_MS);
    return () => clearTimeout(timer);
  }, [fetching, online]);

  const memHere = mem.key === key && mem.data !== null && mem.at ? { data: mem.data, at: mem.at, persisted: mem.persisted } : null;
  const shown = pickShown<T>(key ?? "", view ? { data: view.data, savedAt: view.savedAt } : null, memHere, patches ?? []);
  const data = shown.data;
  const reading = view === undefined && !!db && !!key;
  const loading = enabled && (reading || (data === null && fetching));
  const here = outcome.key === key ? outcome : null;
  return {
    data: enabled && allowed ? data : null,
    savedAt: enabled && allowed ? shown.savedAt : null,
    fromCache: enabled && allowed && fromCacheOf({ hasData: data !== null, online, fresh: !!here?.ok, failed: !!here && !here.ok, fetching, slow }),
    loading,
    notSaved: enabled && !loading && data === null,
    error: failure && failure.key === key ? failure.message : null,
    refresh: () => run(),
  };
}
