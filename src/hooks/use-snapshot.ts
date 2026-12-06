"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { canSee, type Access } from "@/lib/offline/roles";
import { isNetworkError, prefetchItems, putSnapshot, readSnapshotView, type PrefetchEntry } from "@/lib/offline/snapshots";

export interface UseSnapshotOptions<T> {
  /** Who may see this data (default "admin" = owner + manager: the safe choice). See the minRole table in docs/offline-page-recipe.md. */
  minRole?: Access;
  /** false = do nothing (no fetch, nothing shown). */
  enabled?: boolean;
  /** After a successful fetch: item snapshots to store from this answer (see `prefetchItems`). */
  prefetch?: (data: T) => PrefetchEntry[];
}

export interface UseSnapshotResult<T> {
  /** The stored value (with changes still waiting to be sent on top), or null. */
  data: T | null;
  /** ISO time the server answered for the value shown. */
  savedAt: string | null;
  /** The value shown is the stored one, not a fresh answer (offline, or the fetch failed for a network reason). */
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
  useEffect(() => {
    fetcherRef.current = fetcher;
    prefetchRef.current = opts.prefetch;
  });
  const accessKey = typeof access === "string" ? access : access.join(",");

  const view = useLiveQuery(async () => (db && key ? ((await readSnapshotView<T>(db, key, role)) ?? null) : null), [db, key, role]);

  // This mount's own picture: the last fetch result (also used when the browser cannot store), and whether it succeeded.
  const [mem, setMem] = useState<{ key: string | null; data: T | null; at: string | null }>({ key: null, data: null, at: null });
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [fetching, setFetching] = useState(false);
  const [failure, setFailure] = useState<{ key: string | null; message: string } | null>(null);
  const runId = useRef(0);
  const inflight = useRef<string | null>(null);

  const run = useCallback(async () => {
    if (!enabled || !key || !allowed || inflight.current === key) return;
    inflight.current = key;
    const id = ++runId.current;
    setFetching(true);
    const startedAt = new Date();
    try {
      const data = await fetcherRef.current();
      if (id !== runId.current) return;
      setFetchedKey(key);
      setFailure(null);
      setMem({ key, data, at: startedAt.toISOString() });
      if (db) {
        try {
          const stored = await putSnapshot(db, key, data, { minRole: access, startedAt });
          const entries = prefetchRef.current?.(data);
          if (stored.stored && entries?.length) void prefetchItems(db, entries, { minRole: access });
        } catch {
          // The browser could not keep it (disk full / database closing): the page still shows the fetched value.
        }
      }
    } catch (e) {
      if (id !== runId.current) return;
      setFetchedKey(null);
      if (!isNetworkError(e)) setFailure({ key, message: e instanceof Error ? e.message : String(e) });
    } finally {
      if (inflight.current === key) inflight.current = null;
      if (id === runId.current) setFetching(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, key, enabled, allowed, accessKey]);

  // Fetch when the key / database / role is ready and whenever the connection comes back.
  useEffect(() => {
    // The fetch is an external-system sync (network); its state updates happen after the await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (online) void run();
  }, [online, run]);

  // A queued write (or an applied one) marked it stale: fetch again as soon as we can.
  const stale = !!view?.stale;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (stale && online) void run();
  }, [stale, online, run]);

  const memHere = mem.key === key ? mem : null;
  const stored = view ?? null;
  const data = (stored?.data ?? memHere?.data ?? null) as T | null;
  const savedAt = stored?.savedAt ?? memHere?.at ?? null;
  const reading = view === undefined && !!db && !!key;
  const loading = enabled && (reading || (data === null && fetching));
  return {
    data: enabled && allowed ? data : null,
    savedAt: enabled && allowed ? savedAt : null,
    fromCache: data !== null && fetchedKey !== key,
    loading,
    notSaved: enabled && !loading && data === null,
    error: failure && failure.key === key ? failure.message : null,
    refresh: run,
  };
}
