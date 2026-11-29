"use client";

import { useTranslation } from "@/hooks/use-translation";
import type { StoreReview } from "@/lib/blink/types/stores";
import { cn } from "@/lib/utils";

type Tx = (k: string, o?: Record<string, unknown>) => string;

/** Blink's note: why the store is not live (rejected), or the earlier reason once resubmitted. */
export function StoreReviewNote({ review, className }: { review: StoreReview; className?: string }) {
  const { t } = useTranslation();
  const tx = t as unknown as Tx;
  if (!review.note) return null;
  const held = review.state === "on_hold";
  return (
    <p className={cn("text-sm font-medium", held ? "text-destructive" : "text-foreground", className)} dir="auto">
      {held ? tx("store.review.blink_note", { note: review.note }) : tx("store.review.resubmitted_note", { note: review.note })}
    </p>
  );
}
