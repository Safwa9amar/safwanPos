"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { getNotifications, getRequiredActions } from "@/app/store/actions";

/** How often the header asks blink-server for the badges (paused while the tab is hidden). */
export const STORE_POLL_MS = 60_000;

/**
 * Calls `fetcher` now and then every `ms`, skipping ticks while the tab is hidden and catching
 * up as soon as it is visible again. A `null` result (offline, 5xx) keeps the last value.
 */
export function usePolled<T>(fetcher: () => Promise<T | null>, ms: number = STORE_POLL_MS) {
  const [data, setData] = useState<T | null>(null);
  const [loaded, setLoaded] = useState(false);
  const aliveRef = useRef(true);

  const refresh = useCallback(async () => {
    const next = await fetcher();
    if (!aliveRef.current) return;
    if (next !== null) setData(next);
    setLoaded(true);
  }, [fetcher]);

  useEffect(() => {
    aliveRef.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (!document.hidden) await refresh();
      if (aliveRef.current) timer = setTimeout(tick, ms);
    };
    const onVisible = () => {
      if (!document.hidden) {
        if (timer) clearTimeout(timer);
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    void tick();
    return () => {
      aliveRef.current = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, ms]);

  return { data, loaded, refresh, setData };
}

/** Dispatched after a store change so the header badge and the panel refetch right away. */
export const STORE_CHANGED_EVENT = "blink-pos:store-changed";
export const notifyStoreChanged = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(STORE_CHANGED_EVENT));
};

export function useRequiredActions() {
  const polled = usePolled(getRequiredActions);
  const { refresh } = polled;
  useEffect(() => {
    const on = () => void refresh();
    window.addEventListener(STORE_CHANGED_EVENT, on);
    return () => window.removeEventListener(STORE_CHANGED_EVENT, on);
  }, [refresh]);
  return polled;
}
const fetchNotifications = () => getNotifications(20);
export const useNotifications = () => usePolled(fetchNotifications);
