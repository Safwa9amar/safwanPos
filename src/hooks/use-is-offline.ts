"use client";

import { useSync } from "@/context/sync-context";

/** True only when Blink could not be reached (not while the first check is still running). */
export function useIsOffline(): boolean {
  return useSync().state.connectivity === "offline";
}
