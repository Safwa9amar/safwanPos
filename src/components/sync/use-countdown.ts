"use client";

import { useEffect, useState } from "react";

/**
 * Counts `initialMs` down once a second and starts again whenever `initialMs` changes (the parent recomputes it now and then).
 * Measures elapsed time from the moment the value arrived and ignores a clock that moves backwards. Null stays null.
 */
export function useCountdown(initialMs: number | null, onExpire?: () => void): number | null {
  const [state, setState] = useState<{ base: number | null; left: number | null }>({ base: initialMs, left: initialMs });

  // A new base value (the parent recomputed it) restarts the count; done during render, so there is no stale frame.
  if (state.base !== initialMs) setState({ base: initialMs, left: initialMs });

  useEffect(() => {
    if (initialMs === null) return;
    const startedAt = Date.now();
    const id = setInterval(() => {
      const left = Math.max(0, initialMs - Math.max(0, Date.now() - startedAt));
      setState((s) => (s.base === initialMs ? { base: initialMs, left } : s));
      if (left === 0) {
        clearInterval(id);
        onExpire?.();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [initialMs, onExpire]);

  return state.base === initialMs ? state.left : initialMs;
}
