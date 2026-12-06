import { FEATURES, type Features } from "@/lib/features";
import type { PosLocalDb } from "@/lib/offline/db";
import { whenIdle } from "@/lib/offline/idle";
import { canSee } from "@/lib/offline/roles";
import { isNetworkError, prefetchItems, putSnapshot, type PrefetchEntry } from "@/lib/offline/snapshots";
import type { SnapshotWarmer } from "@/lib/offline/warm/types";

/** A saved copy younger than this is not fetched again by the warm-up. */
export const WARM_TTL_MS = 30 * 60 * 1000;
/** Requests at the same time. */
export const WARM_SNAPSHOT_CONCURRENCY = 2;

export interface WarmSnapshotsResult {
  /** Warmers the role may see and whose feature is on. */
  eligible: number;
  /** Saved now. */
  fetched: number;
  /** Already saved less than the TTL ago. */
  fresh: number;
  /** Failed (the server said no, or the answer could not be saved). */
  failed: number;
  /** The run ended early: offline, role changed, signed out. */
  stopped: boolean;
}

export interface WarmSnapshotsOptions {
  warmers: SnapshotWarmer[];
  now?: () => Date;
  ttlMs?: number;
  concurrency?: number;
  features?: Features;
  /** Wait for an idle moment before starting. */
  idle?: boolean;
  /** Return false to stop at once (offline, signed out, the acting role changed). Checked before every request and after it. */
  shouldContinue?: () => boolean;
}

/**
 * Saves the default view of every page the acting `role` may open, in the background, so a page nobody opened online still opens
 * offline. Same storing path as `useSnapshot` (`putSnapshot` with the page's `minRole`, `ensureOk` errors, the role guard inside
 * `putSnapshot`). Skips keys saved less than `ttlMs` ago (and not marked stale), takes `concurrency` requests at a time, stops at
 * once when `shouldContinue` says so or a request fails because the connection dropped, and a failing warmer never stops the rest.
 * Never throws.
 */
export async function warmSnapshots(db: PosLocalDb, role: string | null | undefined, opts: WarmSnapshotsOptions): Promise<WarmSnapshotsResult> {
  const now = opts.now ?? (() => new Date());
  const features: Features = opts.features ?? FEATURES;
  const go = () => (opts.shouldContinue ? opts.shouldContinue() : true);
  const result: WarmSnapshotsResult = { eligible: 0, fetched: 0, fresh: 0, failed: 0, stopped: false };
  try {
    if (opts.idle) await whenIdle();
    const seen = new Set<string>();
    const todo = opts.warmers.filter((w) => {
      if (seen.has(w.key)) return false;
      seen.add(w.key);
      return (!w.feature || features[w.feature]) && canSee(role, w.minRole);
    });
    result.eligible = todo.length;
    let next = 0;
    const halt = () => {
      result.stopped = true;
      next = todo.length; // the other worker takes nothing more
    };
    const worker = async () => {
      while (next < todo.length) {
        if (!go()) return halt();
        const w = todo[next++];
        try {
          const row = await db.snapshots.get(w.key);
          if (row && !row.staleAt && now().getTime() - Date.parse(row.savedAt) < (opts.ttlMs ?? WARM_TTL_MS)) {
            result.fresh++;
            continue;
          }
          const startedAt = now();
          const data = await w.fetch();
          // The connection dropped or the role changed while the request ran: do not store (the role guard in `putSnapshot` also refuses).
          if (!go()) return halt();
          const put = await putSnapshot(db, w.key, data, { minRole: w.minRole, startedAt, now });
          if (!put.stored) {
            // Too big / superseded by a newer change: nothing wrong with the connection; just not saved.
            if (put.reason === "forbidden") return halt();
            result.failed++;
            continue;
          }
          result.fetched++;
          const entries = w.prefetch?.(data)?.filter((e): e is PrefetchEntry & { data: unknown } => e.data !== undefined) ?? [];
          if (entries.length) await prefetchItems(db, entries, { minRole: w.minRole, now, shouldContinue: go });
        } catch (e) {
          // The connection dropped: the next ones would fail too. Anything else (a refusal, a bad answer): skip this one, go on.
          if (isNetworkError(e)) return halt();
          result.failed++;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(opts.concurrency ?? WARM_SNAPSHOT_CONCURRENCY, todo.length || 1)) }, worker));
  } catch {
    // The database closed (sign-out, store switch): nothing to do.
    result.stopped = true;
  }
  return result;
}
