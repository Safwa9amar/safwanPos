import { applyPatchesTo } from "@/lib/offline/snapshots";
import type { SnapPatch } from "@/lib/offline/snapshot-types";

/**
 * What `useSnapshot` shows, as pure functions (the hook only wires state to them).
 *
 * Two copies of a page's data can exist: the STORED one (IndexedDB, with waiting changes on top) and the one this mount just
 * FETCHED. The fetched one is the server's latest answer, so when it could not be stored (too big, storage failing) or the store has
 * not caught up yet, it must win: a stored copy can never freeze the page on an old row while online.
 */
export interface StoredCopy<T> {
  data: T;
  savedAt: string;
}
export interface FetchedCopy<T> {
  data: T;
  /** ISO time the fetch STARTED (the stored row of this fetch is saved at or after it). */
  at: string;
  /** The answer was written to the store (or the store holds something newer). */
  persisted: boolean;
}

export function pickShown<T>(key: string, stored: StoredCopy<T> | null, fetched: FetchedCopy<T> | null, patches: SnapPatch[]): { data: T | null; savedAt: string | null } {
  if (fetched && (!fetched.persisted || !stored || stored.savedAt < fetched.at)) {
    return { data: patches.length ? applyPatchesTo(fetched.data, key, patches) : fetched.data, savedAt: fetched.at };
  }
  return stored ? { data: stored.data, savedAt: stored.savedAt } : { data: null, savedAt: null };
}

/** After this long without an answer from the server, a page that shows a saved copy says so. */
export const SLOW_FETCH_MS = 1_500;

export interface CacheInput {
  hasData: boolean;
  /** Blink may be reachable (not known offline). */
  online: boolean;
  /** The last fetch of this key succeeded: the data is the server's latest answer. */
  fresh: boolean;
  /** The last fetch of this key failed. */
  failed: boolean;
  fetching: boolean;
  /** `fetching` has lasted past SLOW_FETCH_MS. */
  slow: boolean;
}

/**
 * "Showing what was saved on this PC": only when the page really shows a saved copy because the fresh answer is not available
 * (offline, the fetch failed, or it is taking a long time). NOT while an online fetch is simply starting or running quickly.
 */
export function fromCacheOf(i: CacheInput): boolean {
  if (!i.hasData) return false;
  if (!i.online) return true;
  if (i.fresh) return false;
  return i.failed || (i.fetching && i.slow);
}
