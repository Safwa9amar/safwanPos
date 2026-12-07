"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { rollValue } from "@/lib/ease";
import { motionEnabledNow } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** Whole-number formatter for counts: a roll passes through fractions. */
export const formatCount = (n: number): string => String(Math.round(n));

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

interface AnimatedNumberProps {
  value: number;
  /** Turns a number into its text (the app's currency formatter, a plain integer...). */
  format: (n: number) => string;
  /** Roll time in ms (default 220). */
  duration?: number;
  /** Count up from zero once when first shown (stat tiles). */
  countUp?: boolean;
  className?: string;
}

/**
 * A number that rolls to its new value. The server and the first client render show the exact final value; the roll
 * only runs afterwards, in a frame callback, and always ends by showing `format(value)` itself, so the figure on screen
 * is never an approximation. With motion off (switch or OS setting) it is a plain span.
 */
export function AnimatedNumber({ value, format, duration = 220, countUp = false, className }: AnimatedNumberProps) {
  // `to` ties a mid-roll figure to its target: a stale one is never shown for a newer value.
  const [rolling, setRolling] = useState<{ to: number; v: number } | null>(null);
  const shown = useRef(countUp ? 0 : value);
  const frame = useRef(0);

  useIsoLayoutEffect(() => {
    if (shown.current === value) return;
    const from = shown.current;
    if (!motionEnabledNow() || from === value || !Number.isFinite(value) || !Number.isFinite(from)) {
      shown.current = value;
      return;
    }
    const startedAt = performance.now();
    const step = (now: number) => {
      const progress = (now - startedAt) / duration;
      if (progress >= 1) {
        shown.current = value;
        setRolling(null);
        return;
      }
      const v = rollValue(from, value, progress);
      shown.current = v;
      setRolling({ to: value, v });
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [value, duration]);

  return <span className={cn("tabular-nums", className)}>{format(rolling && rolling.to === value ? rolling.v : value)}</span>;
}
