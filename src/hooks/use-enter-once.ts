"use client";

import { useEffect, useState } from "react";

/**
 * True while a list may still play its entrance, false for good once its first rows have been on screen for `settleMs`.
 * Put the result on a `list-enter` / `tile-enter` container: the first rows (capped in CSS) rise in once, and a filter,
 * search, sort, page change or data refresh later never replays it because the class is gone by then. `count` is the
 * number of rows; while it is 0 (data still loading) the window stays open so rows that arrive late still animate once.
 * With motion off the CSS is zeroed, so this needs no motion check.
 */
export function useEnterOnce(count: number, settleMs = 700): boolean {
  const [open, setOpen] = useState(true);
  const has = count > 0;
  useEffect(() => {
    if (!has) return;
    const id = window.setTimeout(() => setOpen(false), settleMs);
    return () => window.clearTimeout(id);
  }, [has, settleMs]);
  return open;
}
