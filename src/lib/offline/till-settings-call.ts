import type { SnapPatch } from "@/lib/offline/snapshot-types";
import { tillSettingsBody, type TillSettings } from "@/lib/till-settings";

/** `/settings/till`: the snapshot key (a normalised `TillSettings`), the body of `PUT /pos/settings` and the optimistic patch. */
export const TILL_SNAP_KEY = "settings.till";

export const tillBody = (patch: Partial<TillSettings>) => tillSettingsBody(patch);

/** What the saved settings will look like, shown at once while the call waits. */
export const tillPatch = (patch: Partial<TillSettings>): SnapPatch[] => [{ key: TILL_SNAP_KEY, op: "merge", fields: { ...patch } }];
