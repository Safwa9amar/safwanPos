import type { SnapPatch } from "@/lib/offline/snapshot-types";
import type { OfflineSettings } from "@/lib/offline/offline-limits";

/** `/settings/offline`: the snapshot key, the call the form makes, and its optimistic patch. See docs/offline-page-recipe.md. */
export const OFFLINE_HOURS_SNAP_KEY = "settings.offline";

export type OfflineHoursInput = { warn_h: number; block_h: number } | { reset: true };

/** The body of `PUT /pos/settings/offline`: `{ warn_h, block_h }`, or `{ reset: true }` to go back to the defaults. */
export const offlineHoursBody = (input: OfflineHoursInput) => ("reset" in input ? { reset: true as const } : { warn_h: input.warn_h, block_h: input.block_h });

/** The hours the till will use once this is saved (a reset means the store's defaults). */
export const offlineHoursAfter = (input: OfflineHoursInput, defaults: OfflineSettings["defaults"]) =>
  "reset" in input ? { warn_h: defaults.warn_h, block_h: defaults.block_h, custom: false } : { warn_h: input.warn_h, block_h: input.block_h, custom: true };

/** What the saved settings will look like, shown at once while the call waits. */
export const offlineHoursPatch = (input: OfflineHoursInput, defaults: OfflineSettings["defaults"]): SnapPatch[] => [
  { key: OFFLINE_HOURS_SNAP_KEY, op: "merge", fields: offlineHoursAfter(input, defaults) },
];
