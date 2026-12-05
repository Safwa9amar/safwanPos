import type { OfflineView } from "@/lib/offline/offline-state";

/** Thrown when the till has been offline for the block limit. `message` is the code, so screens can map it. */
export class OfflineBlockedError extends Error {
  readonly code = "offline_blocked";
  constructor(
    readonly hours: number,
    readonly limitH: number
  ) {
    super("offline_blocked");
    this.name = "OfflineBlockedError";
  }
}

export const isOfflineBlocked = (e: unknown): boolean => e instanceof OfflineBlockedError || (e instanceof Error && e.message === "offline_blocked");

/** Pure guard for `enqueue`: throws `OfflineBlockedError` in the blocked phase, otherwise returns. */
export function assertNotBlocked(view: Pick<OfflineView, "phase" | "hours" | "limits">): void {
  if (view.phase === "blocked") throw new OfflineBlockedError(view.hours, view.limits.block_h);
}
