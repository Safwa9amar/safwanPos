import type { SyncLimits } from "@/lib/offline/types";

/** What the till uses until the first heartbeat has brought the server's limits (spec §7). */
export const DEFAULT_LIMITS: SyncLimits = { warn_h: 12, block_h: 72 };
/** The last warning starts this long before the block (shorter when the store's limits are close together, see `lastWarningStartH`). */
export const LAST_WARNING_BEFORE_BLOCK_H = 12;

/**
 * Hours offline at which the last warning starts: 12 h before the block, but never before the first warning and
 * never so late that the ordinary warning has no room. When the gap between the two limits is under 24 h the last
 * warning takes the second half of it (2 h / 6 h -> last warning from 4 h; 12 h / 72 h -> from 60 h, as before).
 */
export function lastWarningStartH(limits: SyncLimits): number {
  const window = Math.min(LAST_WARNING_BEFORE_BLOCK_H, (limits.block_h - limits.warn_h) / 2);
  return limits.block_h - window;
}
/** A warning (never a block) at this many waiting operations. */
export const MANY_WAITING = 500;
const HOUR_MS = 3_600_000;

export type OfflinePhase = "synced" | "offline" | "warning" | "last_warning" | "blocked";

export interface OfflineInput {
  /** ISO of the last completed sync round; null = never synced. */
  lastSyncAt: string | null;
  /** The latest clock reading ever kept on this PC (ISO); only moves forward. */
  clockSeenAt: string | null;
  now: Date;
  limits?: SyncLimits | null;
  pending: number;
  /** The last round reached Blink. */
  online: boolean;
}

export interface OfflineView {
  phase: OfflinePhase;
  ageMs: number;
  /** Whole hours offline. */
  hours: number;
  limits: SyncLimits;
  /** Time left before new records are refused; null when the till never synced. */
  blocksInMs: number | null;
  manyWaiting: boolean;
}

export const OFFLINE_IDLE: OfflineView = { phase: "synced", ageMs: 0, hours: 0, limits: DEFAULT_LIMITS, blocksInMs: null, manyWaiting: false };

/** The larger of the PC clock and the last time seen: setting the date back cannot shorten an outage. */
export function effectiveNowMs(now: Date, clockSeenAt: string | null): number {
  const seen = clockSeenAt ? Date.parse(clockSeenAt) : NaN;
  return Math.max(now.getTime(), Number.isNaN(seen) ? 0 : seen);
}

/** The value to store as `clockSeenAt` after reading the clock, or null when the stored value is already as high. */
export function nextClockSeen(clockSeenAt: string | null, now: Date): string | null {
  const seen = clockSeenAt ? Date.parse(clockSeenAt) : NaN;
  const eff = effectiveNowMs(now, clockSeenAt);
  return Number.isNaN(seen) || eff > seen ? new Date(eff).toISOString() : null;
}

/** How far ahead of Blink's clock the kept "latest clock reading" may stay. */
export const CLOCK_AHEAD_SLACK_MS = 5 * 60_000;

/**
 * When a heartbeat shows the stored clock reading is further ahead of Blink's clock than the slack, bring it down to
 * `server_now + slack` (a PC clock that was set forward and back must not keep the till looking freshly synced, nor
 * blocked, for days). Returns the value to store, or null when it is fine.
 */
export function clampClockSeen(clockSeenAt: string | null, serverNow: string): string | null {
  const seen = clockSeenAt ? Date.parse(clockSeenAt) : NaN;
  const server = Date.parse(serverNow);
  if (Number.isNaN(seen) || Number.isNaN(server)) return null;
  const cap = server + CLOCK_AHEAD_SLACK_MS;
  return seen > cap ? new Date(cap).toISOString() : null;
}

export function sanitizeLimits(l?: SyncLimits | null): SyncLimits {
  return l && Number.isFinite(l.warn_h) && Number.isFinite(l.block_h) && l.warn_h > 0 && l.block_h > l.warn_h ? l : DEFAULT_LIMITS;
}

export function offlineView(i: OfflineInput): OfflineView {
  const limits = sanitizeLimits(i.limits);
  const manyWaiting = i.pending >= MANY_WAITING;
  const synced = i.lastSyncAt ? Date.parse(i.lastSyncAt) : NaN;
  if (Number.isNaN(synced)) return { ...OFFLINE_IDLE, phase: i.online ? "synced" : "offline", limits, manyWaiting };

  const ageMs = Math.max(0, effectiveNowMs(i.now, i.clockSeenAt) - synced);
  const warn = limits.warn_h * HOUR_MS;
  const block = limits.block_h * HOUR_MS;
  const last = lastWarningStartH(limits) * HOUR_MS;
  const phase: OfflinePhase = ageMs >= block ? "blocked" : ageMs >= last ? "last_warning" : ageMs >= warn ? "warning" : i.online ? "synced" : "offline";
  return { phase, ageMs, hours: Math.floor(ageMs / HOUR_MS), limits, blocksInMs: Math.max(0, block - ageMs), manyWaiting };
}

/** 11 h 20 min left -> { hours: 11, minutes: 20 }; rounded up, so the countdown never shows 0 while time is left. */
export function splitDuration(ms: number): { hours: number; minutes: number } {
  const total = Math.max(0, Math.ceil(ms / 60_000));
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}
