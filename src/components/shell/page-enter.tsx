"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

import { motionEnabledNow } from "@/lib/motion";

/**
 * Page content rises in a touch (opacity + 4px, 160ms) when the route changes. Nothing is remounted or keyed: the
 * animation is replayed on the same wrapper through the Web Animations API, so the sidebar, header, number pad and the
 * page's own state are untouched. The wrapper is a plain flex column filling the main area, like the page roots it holds.
 */
export function PageEnter({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = ref.current;
    if (!el || typeof el.animate !== "function" || !motionEnabledNow()) return;
    el.animate(
      [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "translateY(0)" }],
      { duration: 160, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
    );
  }, [pathname]);

  return (
    <div ref={ref} className="flex min-h-0 flex-1 flex-col">
      {children}
    </div>
  );
}
