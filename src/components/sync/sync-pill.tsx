"use client";

import Link from "next/link";
import { AlertTriangle, Cloud, CloudOff, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useSync } from "@/context/sync-context";
import type { SyncState } from "@/lib/offline/engine";
import type { OfflineView } from "@/lib/offline/offline-state";
import { cn } from "@/lib/utils";

type Look = { icon: typeof Cloud; label: string; tone: string; spin?: boolean };

function look(s: SyncState, refused: number, offline: OfflineView, t: (k: string, o?: Record<string, unknown>) => string): Look {
  if (offline.phase === "blocked") return { icon: AlertTriangle, label: t("offline.pill.blocked"), tone: "text-red-600 border-red-200 bg-red-50 dark:bg-red-950/40" };
  if (offline.phase === "last_warning") return { icon: AlertTriangle, label: t("offline.pill.last_warning", { hours: offline.hours }), tone: "text-red-600 border-red-200 bg-red-50 dark:bg-red-950/40" };
  if (offline.phase === "warning") return { icon: CloudOff, label: t("offline.pill.warning", { hours: offline.hours }), tone: "text-amber-700 border-amber-200 bg-amber-50 dark:bg-amber-950/40" };
  if (refused > 0) return { icon: AlertTriangle, label: t("sync.pill.refused", { count: refused }), tone: "text-red-600 border-red-200 bg-red-50 dark:bg-red-950/40" };
  if (s.problem) return { icon: AlertTriangle, label: t("sync.pill.problem"), tone: "text-red-600 border-red-200 bg-red-50 dark:bg-red-950/40" };
  if (s.phase === "pushing" && s.total > 0) {
    return { icon: RefreshCw, label: t("sync.pill.syncing", { done: s.done, total: s.total }), tone: "text-sky-700 border-sky-200 bg-sky-50 dark:bg-sky-950/40", spin: true };
  }
  if (s.connectivity === "offline") {
    return {
      icon: CloudOff,
      label: s.pending > 0 ? t("sync.pill.offline_waiting", { count: s.pending }) : t("sync.pill.offline"),
      tone: "text-amber-700 border-amber-200 bg-amber-50 dark:bg-amber-950/40",
    };
  }
  if (s.connectivity === "unknown" && s.pending === 0) return { icon: Cloud, label: t("sync.pill.checking"), tone: "text-muted-foreground border-border bg-transparent" };
  if (s.pending > 0) return { icon: RefreshCw, label: t("sync.pill.waiting", { count: s.pending }), tone: "text-sky-700 border-sky-200 bg-sky-50 dark:bg-sky-950/40" };
  return { icon: Cloud, label: t("sync.pill.synced"), tone: "text-emerald-700 border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40" };
}

/** Header status: Synced / Offline · N waiting / Syncing a of b / Sync problem. Opens the sync centre. */
export function SyncPill() {
  const { t } = useTranslation();
  const { state, refusedCount, offline } = useSync();
  const { icon: Icon, label, tone, spin } = look(state, refusedCount, offline, t as never);
  const pct = state.phase === "pushing" && state.total > 0 ? Math.round((state.done / state.total) * 100) : null;

  return (
    <Link
      href="/settings/sync"
      aria-label={label}
      title={label}
      className={cn("relative flex h-8 items-center gap-1.5 overflow-hidden rounded-full border px-2.5 text-xs font-medium transition-colors duration-200", tone, spin && "animate-soft-pulse")}
    >
      <Icon key={`i-${tone}`} className={cn("swap-in h-4 w-4 shrink-0", spin && "animate-spin")} aria-hidden />
      <span key={`l-${tone}`} className="swap-in hidden whitespace-nowrap sm:inline" aria-live="polite">{label}</span>
      {pct !== null && <span className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-current rtl:origin-right" style={{ transform: `scaleX(${pct / 100})` }} aria-hidden />}
    </Link>
  );
}
