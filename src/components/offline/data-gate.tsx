"use client";

import type { ReactNode } from "react";
import { Loader2, PackageSearch } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSync } from "@/context/sync-context";
import { useTranslation } from "@/hooks/use-translation";

/**
 * Shows the screen once this PC holds a copy of the store's data. A till that has never synced has
 * nothing to show: it says so and offers to try again (same wording as the sales screen).
 */
export function DataGate({ loading, ready, children }: { loading: boolean; ready: boolean; children: ReactNode }) {
  const { t } = useTranslation();
  const { syncNow } = useSync();
  if (loading) {
    return (
      <div className="flex h-[calc(100vh-64px)] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }
  if (!ready) {
    return (
      <div className="flex h-[calc(100vh-64px)] flex-col items-center justify-center gap-3 p-6 text-center">
        <PackageSearch className="h-10 w-10 text-muted-foreground" aria-hidden />
        <h2 className="font-poppins text-lg font-semibold">{t("pos.firstSyncTitle")}</h2>
        <p className="max-w-sm text-sm text-muted-foreground">{t("pos.firstSyncBody")}</p>
        <Button onClick={syncNow}>{t("pos.firstSyncRetry")}</Button>
      </div>
    );
  }
  return <>{children}</>;
}
