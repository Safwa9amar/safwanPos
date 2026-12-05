import type { SyncLimits } from "@/lib/offline/types";

/** What `GET/PUT /pos/settings/offline` returns (blink-server). */
export interface OfflineSettings {
  warn_h: number;
  block_h: number;
  /** The store chose its own numbers (false = the Blink defaults apply). */
  custom: boolean;
  defaults: SyncLimits;
  bounds: { warn_min: number; block_max: number };
}

/** The server's own bounds, used until it tells us (and by the checks below). */
export const OFFLINE_BOUNDS = { warn_min: 1, block_max: 168 } as const;

export type OfflineLimitsErrorKey =
  | "settings.offline.error.not_whole"
  | "settings.offline.error.warn_min"
  | "settings.offline.error.block_max"
  | "settings.offline.error.block_after_warn";

export interface OfflineLimitsErrors {
  warn_h?: OfflineLimitsErrorKey;
  block_h?: OfflineLimitsErrorKey;
}

const isWhole = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n);

/**
 * The rules of the server (integers, 1 <= warn <= 167, 2 <= block <= 168, block > warn), as translation keys so the
 * form can show them in the user's language. Returns an empty object when the pair is valid.
 */
export function validateOfflineLimits(warn: unknown, block: unknown, bounds: { warn_min: number; block_max: number } = OFFLINE_BOUNDS): OfflineLimitsErrors {
  const errors: OfflineLimitsErrors = {};
  if (!isWhole(warn)) errors.warn_h = "settings.offline.error.not_whole";
  else if (warn < bounds.warn_min) errors.warn_h = "settings.offline.error.warn_min";
  if (!isWhole(block)) errors.block_h = "settings.offline.error.not_whole";
  else if (block > bounds.block_max) errors.block_h = "settings.offline.error.block_max";
  else if (isWhole(warn) && block <= warn) errors.block_h = "settings.offline.error.block_after_warn";
  return errors;
}

export const hasOfflineLimitsErrors = (e: OfflineLimitsErrors): boolean => Boolean(e.warn_h || e.block_h);
