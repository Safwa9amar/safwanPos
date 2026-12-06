"use client";

import { useEffect, useRef, useState } from "react";

import { getOrdersCount } from "@/app/orders/actions";
import { useCanActOnline } from "@/hooks/use-can-act-online";
import { playSound } from "@/lib/sounds";
import type { ApiOrdersCount } from "@/lib/blink/types/orders";

/** How often the till asks blink-server about online orders. */
export const ORDERS_POLL_MS = 10_000;

/**
 * Polls the pending/active online-order counts. With `ring`, plays a sound whenever
 * the number of orders waiting for a decision goes UP (a new order arrived) — the
 * first reading never rings. Pauses while the tab is hidden and catches up on return, and does not ask at all while there is
 * no internet (the last counts stay; polling starts again by itself when the connection returns).
 */
export function useOrdersCount({ ring = false }: { ring?: boolean } = {}): ApiOrdersCount | null {
  const [counts, setCounts] = useState<ApiOrdersCount | null>(null);
  const lastPending = useRef<number | null>(null);
  const online = useCanActOnline();

  useEffect(() => {
    if (!online) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      if (typeof document !== "undefined" && document.hidden) {
        timer = setTimeout(tick, ORDERS_POLL_MS);
        return;
      }
      const next = await getOrdersCount();
      if (!alive) return;
      if (next) {
        if (ring && lastPending.current !== null && next.pending > lastPending.current) {
          playSound("warning");
          playSound("success");
        }
        lastPending.current = next.pending;
        setCounts(next);
      }
      timer = setTimeout(tick, ORDERS_POLL_MS);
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
      alive = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ring, online]);

  return counts;
}
