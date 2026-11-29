"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * One-shot `?param=value` deep link (used by the search palette: `?new=1`,
 * `?add=<id>`, `?pack=<id>`, `?pay=1`). Runs `handler` once per value and then
 * drops the param from the URL (history.replaceState: no navigation, no
 * refetch) so a refresh does not repeat it. Pass `ready=false` to wait for data.
 */
export function useDeepLink(param: string, handler: (value: string) => void, ready = true) {
  const params = useSearchParams();
  const value = params.get(param);
  const handled = useRef<string | null>(null);
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  });

  useEffect(() => {
    if (value === null) {
      handled.current = null;
      return;
    }
    if (!ready || handled.current === value) return;
    handled.current = value;
    const url = new URL(window.location.href);
    url.searchParams.delete(param);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    latest.current(value);
  }, [value, param, ready]);
}
