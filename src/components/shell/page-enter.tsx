"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

import { motionEnabledNow } from "@/lib/motion";

/**
 * Page content rises in on a route change: opacity + 10px, 220ms, ease-out. The animation runs on the wrapper through the
 * Web Animations API (on mount for a new page, on pathname change for a dynamic route that keeps its component), so the
 * sidebar, header and the page's own state are never keyed or remounted by it. The wrapper is a plain flex column filling the main area, like the page roots it holds.
 *
 * `.page-enter` also drives the section stagger (globals.css): the first level of siblings holding more than one element
 * (header, stat tiles, filters, main card...) fades up one after the other, ~400ms in total. It is CSS on the freshly
 * mounted page, so it plays on a hard load as well and never blocks a click, scan or focus.
 */
// Each page renders its own layout, so this component remounts on every navigation; "first" has to live outside it.
// The very first mount (hard load) only gets the section stagger, every later mount is a route change.
let appShown = false;

export function PageEnter({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!appShown) {
      appShown = true;
      return;
    }
    const el = ref.current;
    if (!el || typeof el.animate !== "function" || !motionEnabledNow()) return;
    el.animate(
      [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
  }, [pathname]);

  return (
    <div ref={ref} className="page-enter flex min-h-0 flex-1 flex-col">
      {children}
    </div>
  );
}
