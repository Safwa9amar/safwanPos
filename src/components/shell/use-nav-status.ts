"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { getNavStatus } from "@/app/nav-actions";
import { usePolled } from "@/components/store/use-polled";

/** Sidebar counters + store open state: every 60 s (paused while hidden) and on each navigation. */
export function useNavStatus() {
  const pathname = usePathname();
  const { data, refresh } = usePolled(getNavStatus);
  useEffect(() => {
    void refresh();
  }, [pathname, refresh]);
  return data;
}
