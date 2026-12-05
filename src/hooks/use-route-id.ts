"use client";

import { usePathname } from "next/navigation";

import { routeIdFromPath } from "@/lib/offline/route-id";

/** The id of a detail page, from `usePathname()` (see `routeIdFromPath`). */
export function useRouteId(base: string): string | null {
  return routeIdFromPath(usePathname(), base);
}
