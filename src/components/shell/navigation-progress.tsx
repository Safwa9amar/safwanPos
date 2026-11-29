"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

const START_EVENT = "blink:navigation-start";
/** If a navigation never lands (redirected back, cancelled), finish the bar anyway. */
const SAFETY_MS = 10_000;

/**
 * Start the bar for a programmatic navigation (`router.push` / `replace`) —
 * link clicks start it on their own.
 */
export function startNavigationProgress() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(START_EVENT));
}

/**
 * Thin Blink-pink bar at the top of the viewport during App Router navigations
 * (same behaviour as the Blink dashboard): starts on internal link clicks or
 * `startNavigationProgress()`, completes when the pathname / search params change.
 * Grows from the inline start, so it mirrors in Arabic.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const safetyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const prevRoute = useRef(pathname + searchParams.toString());

  const done = useCallback(() => {
    if (safetyTimer.current) clearTimeout(safetyTimer.current);
    setState((s) => (s === "idle" ? s : "done"));
    hideTimer.current = setTimeout(() => setState("idle"), 300);
  }, []);

  const start = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (safetyTimer.current) clearTimeout(safetyTimer.current);
    setState("loading");
    safetyTimer.current = setTimeout(done, SAFETY_MS);
  }, [done]);

  // The route changed: the navigation landed.
  useEffect(() => {
    const route = pathname + searchParams.toString();
    if (route !== prevRoute.current) {
      prevRoute.current = route;
      done();
    }
  }, [pathname, searchParams, done]);

  // Internal link clicks and programmatic starts.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as HTMLElement | null)?.closest("a");
      if (!anchor || anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || /^(mailto|tel):/.test(href)) return;
      if (anchor.target && anchor.target !== "_self") return;
      const url = new URL(href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname + url.search !== window.location.pathname + window.location.search) start();
    };
    document.addEventListener("click", onClick, { capture: true });
    window.addEventListener(START_EVENT, start);
    return () => {
      document.removeEventListener("click", onClick, { capture: true });
      window.removeEventListener(START_EVENT, start);
    };
  }, [start]);

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      if (safetyTimer.current) clearTimeout(safetyTimer.current);
    },
    []
  );

  if (state === "idle") return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]" role="progressbar" aria-busy="true">
      <div
        className={`h-full origin-left bg-primary shadow-[0_0_10px_hsl(var(--primary)/0.6)] rtl:origin-right ${
          state === "loading" ? "animate-nav-progress-loading" : "animate-nav-progress-done"
        }`}
      />
    </div>
  );
}
