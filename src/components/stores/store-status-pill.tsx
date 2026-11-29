"use client";

import { useTranslation } from "@/hooks/use-translation";
import type { StoreReviewState } from "@/lib/blink/types/stores";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

const TONE: Record<StoreReviewState, { cls: string; dot: string; label: string }> = {
  live: { cls: "bg-success/10 text-success", dot: "bg-success", label: "stores.status.active" },
  in_review: { cls: "bg-warning/15 text-warning", dot: "bg-warning", label: "store.review.pill.in_review" },
  resubmitted: { cls: "bg-warning/15 text-warning", dot: "bg-warning", label: "store.review.pill.in_review" },
  on_hold: { cls: "bg-destructive/10 text-destructive", dot: "bg-destructive", label: "store.review.pill.not_live" },
  hidden: { cls: "bg-muted text-muted-foreground", dot: "bg-muted-foreground", label: "stores.status.inactive" },
};

/** Blink's review state of a store: active, under review, not live (rejected / taken offline), inactive. */
export function StoreStatusPill({ state, className }: { state: StoreReviewState; className?: string }) {
  const { t } = useTranslation();
  const tone = TONE[state];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold", tone.cls, className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", tone.dot)} aria-hidden />
      {(t as unknown as Tx)(tone.label)}
    </span>
  );
}
