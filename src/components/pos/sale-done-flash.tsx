"use client";

import { useEffect } from "react";

import { useCurrency } from "@/hooks/use-currency";
import { useMotionEnabled } from "@/hooks/use-motion-enabled";
import { useTranslation } from "@/hooks/use-translation";

/** How long the confirmation stays up. The sale is long since saved: this is only the "done" signal. */
const SHOW_MS = 700;

/**
 * The "sale recorded" moment: a circle with a check mark drawn on, and the change to hand back under it.
 * Non-modal on purpose: it never takes focus and never intercepts a click (`pointer-events-none`), it sits over the till
 * for under a second, and any key press (a scan) or tap dismisses it at once. With motion off it is not drawn at all.
 */
export function SaleDoneFlash({ change, onDone }: { change: number; onDone: () => void }) {
  const { t } = useTranslation();
  const { formatCurrency } = useCurrency();
  const motionOn = useMotionEnabled();

  useEffect(() => {
    if (!motionOn) {
      onDone();
      return;
    }
    const timer = window.setTimeout(onDone, SHOW_MS);
    // Capture + passive: never blocks or swallows the key / tap that dismisses it.
    window.addEventListener("keydown", onDone, { capture: true, passive: true });
    window.addEventListener("pointerdown", onDone, { capture: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onDone, { capture: true });
      window.removeEventListener("pointerdown", onDone, { capture: true });
    };
  }, [motionOn, onDone]);

  if (!motionOn) return null;

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[60] grid place-items-center">
      <div className="animate-sale-out flex flex-col items-center gap-3 rounded-3xl border bg-card/95 px-8 py-6 shadow-lg">
        <div className="grid h-20 w-20 animate-pop-in place-items-center rounded-full bg-success text-success-foreground">
          <svg viewBox="0 0 24 24" className="h-11 w-11" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} strokeDasharray={1} className="animate-check" />
          </svg>
        </div>
        {change > 0 && (
          <div className="text-center">
            <p className="text-xs font-semibold text-muted-foreground">{t("pos.pay.changeTitle")}</p>
            <p className="whitespace-nowrap text-2xl font-extrabold tabular-nums text-success">{formatCurrency(change)}</p>
          </div>
        )}
      </div>
    </div>
  );
}
