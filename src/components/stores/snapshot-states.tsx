"use client";

import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { NotSavedYet } from "@/components/offline/saved-data-note";
import type { UseSnapshotResult } from "@/hooks/use-snapshot";

/**
 * The three non-data states every snapshot page has, in one place: loading spinner, "not saved on this PC yet", or the page.
 * `children` renders only when there is data (or a server error to show with it); `waiting` = the page is not ready to read (an id).
 */
export function SnapshotGate<T>({ snap, waiting = false, children }: { snap: UseSnapshotResult<T>; waiting?: boolean; children: (data: T | null) => ReactNode }) {
  if (waiting || snap.loading) {
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  if (!snap.data && snap.notSaved && !snap.error) {
    return (
      <div className="mx-auto w-full max-w-2xl p-4 md:p-6">
        <NotSavedYet onRetry={() => void snap.refresh()} />
      </div>
    );
  }
  return <>{children(snap.data)}</>;
}
