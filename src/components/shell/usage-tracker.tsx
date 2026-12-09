"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

import { trackPage } from "@/lib/usage";

/** Counts one page view per navigation (route pattern only). Renders nothing. */
export function UsageTracker() {
  const pathname = usePathname();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!pathname || last.current === pathname) return;
    last.current = pathname;
    trackPage(pathname);
  }, [pathname]);
  return null;
}
