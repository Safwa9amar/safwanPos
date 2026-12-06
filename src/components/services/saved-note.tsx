"use client";

import { SavedDataNote } from "@/components/offline/saved-data-note";
import { useSync } from "@/context/sync-context";

/**
 * `SavedDataNote` that also shows the age of the figures when the connection drops AFTER a successful fetch (then `fromCache` is
 * still false although what is on screen is only as new as `savedAt`). Same props.
 */
export function SavedNote({ savedAt, fromCache, className }: { savedAt: string | null | undefined; fromCache: boolean; className?: string }) {
  const offline = useSync().state.connectivity === "offline";
  return <SavedDataNote savedAt={savedAt} fromCache={fromCache || offline} className={className} />;
}
