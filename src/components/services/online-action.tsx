"use client";

import type { ReactNode } from "react";

import { NeedsInternetNote } from "@/components/offline/needs-internet-note";
import { useSync } from "@/context/sync-context";
import { canUseOnlineOnly } from "@/lib/offline/online-only-controls";

/**
 * A control of this area that moves money, calls a provider or reveals a card key. Online: the control. Offline (or before the
 * first connection check): the plain reason (`messageKey`, a `services.needs.*` string) instead, never a queued action.
 * Same rule as the foundation's `OnlineOnly`, with a message that says WHY this one cannot wait.
 */
export function OnlineAction({ children, messageKey }: { children: ReactNode; messageKey: string }) {
  const usable = canUseOnlineOnly(useSync().state.connectivity);
  return usable ? <>{children}</> : <NeedsInternetNote messageKey={messageKey} />;
}

/** True when Blink was reached (polling and provider calls are allowed). Same test as `OnlineOnly`. */
export function useServicesOnline(): boolean {
  return canUseOnlineOnly(useSync().state.connectivity);
}
