"use client";

import type { ReactNode } from "react";

import { NeedsInternetNote } from "@/components/offline/needs-internet-note";
import { useSync } from "@/context/sync-context";
import { ONLINE_ONLY_KEY, canUseOnlineOnly } from "@/lib/offline/online-only-controls";

/**
 * A control that only works with internet (photo upload, import, Blink Library, invoice scan…; see
 * ONLINE_ONLY_CONTROLS). Online: renders its children. Offline: the "needs internet" note instead, so it never fails silently.
 */
export function OnlineOnly({ children, inline = false }: { children: ReactNode; inline?: boolean }) {
  const usable = canUseOnlineOnly(useSync().state.connectivity);
  if (usable) return <>{children}</>;
  return inline ? (
    <span className="inline-flex items-center text-xs text-muted-foreground" role="status">
      <NeedsInternetNote messageKey={ONLINE_ONLY_KEY} />
    </span>
  ) : (
    <NeedsInternetNote messageKey={ONLINE_ONLY_KEY} />
  );
}
