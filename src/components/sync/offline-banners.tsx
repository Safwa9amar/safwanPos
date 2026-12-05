"use client";

import Link from "next/link";
import { AlertTriangle, CloudOff, FileDown, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useCountdown } from "@/components/sync/use-countdown";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { OfflineView } from "@/lib/offline/offline-state";
import { splitDuration } from "@/lib/offline/offline-state";
import { cn } from "@/lib/utils";

export interface OfflineBannersProps {
  view: OfflineView;
  /** Operations waiting on this PC. */
  pending: number;
  /** "Try to sync" was pressed and a round is running. */
  trying?: boolean;
  /** "Try to sync" finished and Blink still could not be reached. */
  stillOffline?: boolean;
  onTrySync: () => void;
  onDownloadRescue: () => void;
  rescuing?: boolean;
  /** Where "Open Sync" goes. */
  syncHref?: string;
  /** Called when the countdown reaches zero, so the parent can recompute the view. */
  onExpire?: () => void;
  className?: string;
}

const AMBER = "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100 [&>svg]:text-amber-700";

interface BarProps {
  tone: "amber" | "red";
  icon: typeof CloudOff;
  title: string;
  body: string;
  className?: string;
  children?: React.ReactNode;
}

function Bar({ tone, icon: Icon, title, body, className, children }: BarProps) {
  return (
    <Alert variant={tone === "red" ? "destructive" : "default"} role={tone === "red" ? "alert" : "status"} className={cn("rounded-none border-x-0 border-t-0", tone === "amber" && AMBER, className)}>
      <Icon className="h-5 w-5" aria-hidden />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <AlertTitle>{title}</AlertTitle>
          <AlertDescription className="text-xs sm:text-sm">{body}</AlertDescription>
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </Alert>
  );
}

/** Persistent banners for the first warning, the last-warning countdown, the block and 500 waiting records (spec §7). Renders nothing otherwise. */
export function OfflineBanners({ view, pending, trying = false, stillOffline = false, onTrySync, onDownloadRescue, rescuing = false, syncHref = "/settings/sync", onExpire, className }: OfflineBannersProps) {
  const { t } = useTranslation();
  const leftMs = useCountdown(view.phase === "last_warning" ? view.blocksInMs : null, onExpire);
  const limit = view.limits.block_h;

  if (view.phase === "blocked") {
    return (
      <Bar tone="red" icon={AlertTriangle} className={className} title={t("offline.banner.blocked_title")} body={t("offline.banner.blocked_body", { hours: view.hours, limit, count: pending })}>
        <Button size="sm" onClick={onTrySync} disabled={trying}>
          <RefreshCw className={cn("h-4 w-4", trying && "animate-spin")} aria-hidden />
          {trying ? t("offline.banner.trying") : t("offline.banner.try_sync")}
        </Button>
        <Button size="sm" variant="outline" onClick={onDownloadRescue} disabled={rescuing}>
          <FileDown className="h-4 w-4" aria-hidden />
          {t("offline.rescue.download")}
        </Button>
        {stillOffline && !trying && <span className="text-xs font-medium">{t("offline.banner.still_offline")}</span>}
      </Bar>
    );
  }
  if (view.phase === "last_warning") {
    const time = t("offline.duration", { ...splitDuration(leftMs ?? 0) });
    return (
      <Bar tone="red" icon={AlertTriangle} className={className} title={t("offline.banner.last_title", { time })} body={t("offline.banner.last_body", { hours: view.hours, limit, count: pending })}>
        <Button size="sm" variant="outline" onClick={onDownloadRescue} disabled={rescuing}>
          <FileDown className="h-4 w-4" aria-hidden />
          {t("offline.rescue.download")}
        </Button>
        <Button size="sm" variant="outline" asChild>
          <Link href={syncHref}>{t("offline.banner.open_sync")}</Link>
        </Button>
      </Bar>
    );
  }
  if (view.phase === "warning") {
    return (
      <Bar tone="amber" icon={CloudOff} className={className} title={t("offline.banner.warning_title", { hours: view.hours })} body={pending > 0 ? t("offline.banner.warning_body", { count: pending }) : t("offline.banner.warning_body_none")}>
        <Button size="sm" variant="outline" asChild>
          <Link href={syncHref}>{t("offline.banner.open_sync")}</Link>
        </Button>
      </Bar>
    );
  }
  if (view.manyWaiting) {
    return <Bar tone="amber" icon={CloudOff} className={className} title={t("offline.banner.many_title")} body={t("offline.banner.many_body", { count: pending })} />;
  }
  return null;
}
