"use client";

import { useSync } from "@/context/sync-context";
import { connectivityGate, type ConnectivityGate } from "@/lib/offline/online-only-controls";

/**
 * "ready" | "pending" | "offline": what to DISPLAY about the connection. Show the "needs internet" wording only for "offline";
 * for "pending" (the first moments after load) disable the control without explaining. To decide whether an action may run,
 * keep using `canUseOnlineOnly` / `useCanActOnline` (false until Blink was reached).
 */
export function useConnectivityGate(): ConnectivityGate {
  return connectivityGate(useSync().state.connectivity);
}

/** True only when Blink could not be reached (never while the first check is running): the condition for any "you are offline" wording. */
export { useIsOffline } from "@/hooks/use-is-offline";
