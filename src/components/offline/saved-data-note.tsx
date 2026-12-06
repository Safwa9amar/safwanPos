"use client";

import { Clock } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";
import { relativeTime } from "@/lib/offline/relative-time";

/**
 * A plain line above a page that shows stored data: "Showing what was saved on this PC — 5 minutes ago".
 * Renders nothing while the page shows a fresh answer. Pass `useSnapshot`'s `savedAt` and `fromCache`.
 */
export function SavedDataNote({ savedAt, fromCache, className }: { savedAt: string | null | undefined; fromCache: boolean; className?: string }) {
  const { t, language } = useTranslation();
  if (!fromCache || !savedAt) return null;
  return (
    <p className={`flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground ${className ?? ""}`} role="status">
      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{t("offline.saved.note", { when: relativeTime(savedAt, language) })}</span>
    </p>
  );
}

/** The state of a page with nothing stored and no connection: "this page has not been saved on this PC yet". */
export function NotSavedYet({ onRetry }: { onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-10 text-center" role="status">
      <h2 className="font-poppins text-lg font-semibold">{t("offline.saved.none_title")}</h2>
      <p className="max-w-sm text-sm text-muted-foreground">{t("offline.saved.none_body")}</p>
      {onRetry && (
        <button type="button" className="mt-2 rounded-md border px-3 py-1.5 text-sm" onClick={onRetry}>
          {t("offline.saved.retry")}
        </button>
      )}
    </div>
  );
}
