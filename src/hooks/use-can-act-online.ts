"use client";

import { useSync } from "@/context/sync-context";
import { canUseOnlineOnly } from "@/lib/offline/online-only-controls";

/**
 * true = Blink was reached (see `canUseOnlineOnly`). The stores / orders / pricing pages read a saved copy offline but every
 * action there (customer-facing, reviewed by Blink, third-party, session-changing) is online only: use this to disable it.
 */
export function useCanActOnline(): boolean {
  return canUseOnlineOnly(useSync().state.connectivity);
}
