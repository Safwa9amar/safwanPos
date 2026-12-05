"use client";

import { AlertTriangle, FileDown, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { OfflineView } from "@/lib/offline/offline-state";
import { cn } from "@/lib/utils";

export interface OfflineBlockedScreenProps {
  view: OfflineView;
  pending: number;
  trying?: boolean;
  stillOffline?: boolean;
  onTrySync: () => void;
  onDownloadRescue: () => void;
  rescuing?: boolean;
  className?: string;
}

/** What a cashier sees where the sale screen would be once the till is blocked: why, what is safe, and the two ways out. */
export function OfflineBlockedScreen({ view, pending, trying = false, stillOffline = false, onTrySync, onDownloadRescue, rescuing = false, className }: OfflineBlockedScreenProps) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex min-h-[60vh] items-center justify-center p-4", className)}>
      <Card className="w-full max-w-xl border-red-300 dark:border-red-900" role="alert">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg text-red-700 dark:text-red-300">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden />
            {t("offline.blocked.title")}
          </CardTitle>
          <CardDescription>{t("offline.blocked.body", { hours: view.hours, limit: view.limits.block_h, count: pending })}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm">{t("offline.blocked.steps")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={onTrySync} disabled={trying}>
              <RefreshCw className={cn("h-4 w-4", trying && "animate-spin")} aria-hidden />
              {trying ? t("offline.banner.trying") : t("offline.banner.try_sync")}
            </Button>
            <Button variant="outline" onClick={onDownloadRescue} disabled={rescuing || pending === 0} title={t("offline.rescue.download_hint")}>
              <FileDown className="h-4 w-4" aria-hidden />
              {t("offline.rescue.download")}
            </Button>
          </div>
          {stillOffline && !trying && <p className="text-sm font-medium text-red-700 dark:text-red-300">{t("offline.banner.still_offline")}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
