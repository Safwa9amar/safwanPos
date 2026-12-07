"use client";

import { useMemo } from "react";

import { useMotionEnabled } from "@/hooks/use-motion-enabled";

/**
 * Recharts entrance props: bars grow over ~500ms, and not at all with motion off (the final chart is drawn at once).
 * Spread on every series: `<Bar {...chartAnim} />`.
 */
export function useChartMotion() {
  const on = useMotionEnabled();
  return useMemo(() => ({ isAnimationActive: on, animationDuration: 500, animationEasing: "ease-out" as const }), [on]);
}
