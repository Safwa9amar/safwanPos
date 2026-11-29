"use server";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import type { NavStatus } from "@/lib/blink/types/nav";

/** GET /pos/nav, or null when it fails (the sidebar then just hides its counters). */
export async function getNavStatus(): Promise<NavStatus | null> {
  try {
    return await blinkFetch<NavStatus>("/pos/nav");
  } catch (e) {
    // 401/423 redirect by throwing — let that through.
    if (!(e instanceof BlinkApiError)) throw e;
    return null;
  }
}
