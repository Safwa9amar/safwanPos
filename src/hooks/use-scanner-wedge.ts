"use client";

import { useEffect, useRef } from "react";

import { WEDGE_IDLE, wedgeStep, type WedgeState } from "@/lib/scanner-wedge";

/** True when the keys are going into something the user is typing in. */
function typingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
}

/**
 * Calls `onScan(code)` when a barcode is scanned while no field is focused (like the till: scan at any time).
 * A scan made inside a field is left to that field. The scanner's Enter is swallowed so it does not press
 * whatever button happens to have the focus.
 */
export function useScannerWedge(onScan: (code: string) => void, enabled = true) {
  const handler = useRef(onScan);
  useEffect(() => {
    handler.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled) return;
    let state: WedgeState = WEDGE_IDLE;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typingTarget(e.target)) {
        state = WEDGE_IDLE;
        return;
      }
      const r = wedgeStep(state, { key: e.key, code: e.code, at: e.timeStamp });
      state = r.state;
      if (r.scan) {
        e.preventDefault();
        e.stopPropagation();
        handler.current(r.scan);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [enabled]);
}
