"use client";

import { Badge } from "@/components/ui/badge";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";

/** One colour per stage, so the list reads at a glance. */
const STATUS_STYLES: Record<string, string> = {
  RECEIVED: "bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-100",
  DIAGNOSING: "bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-900 dark:text-sky-100",
  WAITING_PARTS: "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-900 dark:text-amber-100",
  IN_REPAIR: "bg-indigo-100 text-indigo-800 border-indigo-300 dark:bg-indigo-900 dark:text-indigo-100",
  READY: "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900 dark:text-emerald-100",
  COLLECTED: "bg-transparent text-muted-foreground",
  CANCELLED: "bg-transparent text-muted-foreground line-through",
};

export function RepairStatusBadge({ status, className }: { status: string; className?: string }) {
  const { t } = useTranslation();
  return (
    <Badge variant="outline" className={cn("whitespace-nowrap", STATUS_STYLES[status], className)}>
      {t(`repairs.statuses.${status}`)}
    </Badge>
  );
}
