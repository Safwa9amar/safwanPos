"use client";

import { Loader2, WifiOff } from "lucide-react";

import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";
import { connectivityGate } from "@/lib/offline/online-only-controls";

/**
 * A short, calm explanation next to a button that cannot work without the internet. `messageKey` is a `sync.needsInternet.*` key.
 * While the connection is still being checked (first moments after load) it says "Checking the connection…" instead, never
 * "needs internet": every wrapper built on this note (`OnlineOnly`, `OnlineAction`, ...) gets that for free.
 */
export function NeedsInternetNote({ messageKey }: { messageKey: string }) {
  const { t } = useTranslation();
  const gate = connectivityGate(useSync().state.connectivity);
  if (gate === "pending") {
    return (
      <p className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground" role="status" aria-busy="true">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
        <span>{t("offline.checking")}</span>
      </p>
    );
  }
  return (
    <p className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground" role="status">
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{t(messageKey)}</span>
    </p>
  );
}
