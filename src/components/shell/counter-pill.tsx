"use client";

import { useRef } from "react";

import { useValueChange } from "@/hooks/use-value-change";
import { popEl } from "@/lib/motion-fx";
import { formatCount, type CounterTone } from "@/lib/nav-model";
import { cn } from "@/lib/utils";

export const COUNTER_TONES: Record<CounterTone, string> = {
  red: "bg-primary text-primary-foreground",
  amber: "bg-warning/20 text-amber-800 dark:text-warning",
  grey: "bg-muted text-muted-foreground",
};

/** A small live counter ("3", "99+"); renders nothing at 0 / unknown. Pops when its number changes. */
export function CounterPill({
  value,
  tone,
  className,
}: {
  value: number | null | undefined;
  tone: CounterTone;
  className?: string;
}) {
  const text = formatCount(value);
  const ref = useRef<HTMLSpanElement>(null);
  // Only a change of a visible number pops: a count that first arrives with the page's data (null -> "3") stays still.
  useValueChange(text, (prev, next) => {
    if (prev !== null && next !== null) popEl(ref.current);
  });
  if (!text) return null;
  return (
    <span ref={ref} className={cn("rounded-full px-2 text-[11px] font-bold leading-5 tabular-nums", COUNTER_TONES[tone], className)}>
      {text}
    </span>
  );
}
