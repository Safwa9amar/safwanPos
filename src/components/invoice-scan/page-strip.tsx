"use client";

import { Loader2, X } from "lucide-react";

import { useTranslation } from "@/hooks/use-translation";
import type { CollectError } from "./use-page-collector";
import type { CollectedPage } from "./use-page-collector";

/** Thumbnails of the collected pages with remove buttons, plus the collector's error. */
export function PageStrip({
  pages,
  busy,
  error,
  onRemove,
  disabled,
}: {
  pages: CollectedPage[];
  busy: boolean;
  error: CollectError | null;
  onRemove: (id: number) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  if (pages.length === 0 && !busy && !error) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {pages.map((p, i) => (
          <div key={p.id} className="relative h-20 w-16 overflow-hidden rounded-md border bg-muted">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.thumb} alt={t("invoice_scan.capture.page_n", { n: i + 1 })} className="h-full w-full object-cover" />
            <span className="absolute bottom-0 start-0 bg-background/80 px-1 text-[10px] font-semibold">{i + 1}</span>
            {!disabled && (
              <button
                type="button"
                onClick={() => onRemove(p.id)}
                aria-label={t("invoice_scan.capture.remove_page")}
                className="absolute end-0 top-0 rounded-bl bg-background/80 p-0.5 hover:bg-destructive hover:text-destructive-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
        {busy && (
          <div className="flex h-20 w-16 items-center justify-center rounded-md border border-dashed">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        )}
      </div>
      {error && <p className="text-sm text-destructive">{t(`invoice_scan.capture.errors.${error}`)}</p>}
    </div>
  );
}
