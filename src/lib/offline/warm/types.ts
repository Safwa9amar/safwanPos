import type { FEATURES } from "@/lib/features";
import type { Access } from "@/lib/offline/roles";
import type { PrefetchEntry } from "@/lib/offline/snapshots";

/**
 * One page answer the till saves in the background, so the page opens offline even if nobody ever opened it online.
 * It must store EXACTLY what the page's own `useSnapshot` stores under the same key (same shape, same `minRole`): share the page's
 * fetcher (`reports-loaders.ts`, `settings-loaders.ts`, the hooks of the area) instead of writing a second one.
 */
export interface SnapshotWarmer {
  /** The snapshot key of the page's DEFAULT view (`snapKey(...)`; keys that carry the day are built when the warmers are listed). */
  key: string;
  /** Who may see it: same value as the page's `useSnapshot` (the runner only fetches what the acting role may see). */
  minRole: Access;
  /** Throws on failure (use `ensureOk`), like a `useSnapshot` fetcher. Never has side effects besides the request. */
  fetch: () => Promise<unknown>;
  /** The page sits behind a feature switch: skipped while `FEATURES[feature]` is off. */
  feature?: keyof typeof FEATURES;
  /** Item snapshots to store from this answer, like `useSnapshot`'s `prefetch`. Only entries that carry `data` are stored (no extra request); `load` entries are ignored. */
  prefetch?: (data: unknown) => PrefetchEntry[];
}

/** An area lists its warmers from a function (some keys depend on today's date). */
export type WarmerList = (now: Date) => SnapshotWarmer[];
