"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { DashPeriod } from "@/lib/blink/types/dashboard";

type Result<T> = { data: T } | { error: string; code?: string };

/**
 * Loads a dashboard for the chosen period through a server action. The latest request wins (a slow
 * answer for an older period never overwrites a newer one), and a failed reload keeps the last
 * data on screen.
 */
export function useDashboardData<T>(
  load: (period: DashPeriod) => Promise<Result<T>>,
  initial: { period: DashPeriod; data: T | null; error: string | null } | null
) {
  const [period, setPeriod] = useState<DashPeriod>(initial?.period ?? "this_week");
  const [data, setData] = useState<T | null>(initial?.data ?? null);
  const [error, setError] = useState<string | null>(initial?.error ?? null);
  const [loading, setLoading] = useState(initial === null);
  const seq = useRef(0);

  const run = useCallback(
    async (p: DashPeriod, markLoading = true) => {
      const mine = ++seq.current;
      if (markLoading) setLoading(true);
      const res = await load(p);
      if (mine !== seq.current) return;
      setLoading(false);
      if ("error" in res) {
        setError(res.error);
        return;
      }
      setError(null);
      setData(res.data);
    },
    [load]
  );

  // Only when nothing was handed over by the server (the all-stores tab loads on first view).
  useEffect(() => {
    // `loading` already starts true in that case.
    if (initial === null) void run(period, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changePeriod = (p: DashPeriod) => {
    setPeriod(p);
    void run(p);
  };

  return { period, data, error, loading, changePeriod, reload: () => run(period) };
}
