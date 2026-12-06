"use client";

import { useTranslation } from "@/hooks/use-translation";

/** "Not saved on this PC yet" with this area's own words (an earnings period / store that was never opened while online). */
export function NotSavedView({ titleKey, bodyKey, onRetry }: { titleKey: string; bodyKey: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-10 text-center" role="status">
      <h2 className="font-poppins text-lg font-semibold">{String(t(titleKey as never))}</h2>
      <p className="max-w-sm text-sm text-muted-foreground">{String(t(bodyKey as never))}</p>
      {onRetry && (
        <button type="button" className="mt-2 rounded-md border px-3 py-1.5 text-sm" onClick={onRetry}>
          {String(t("offline.saved.retry"))}
        </button>
      )}
    </div>
  );
}
