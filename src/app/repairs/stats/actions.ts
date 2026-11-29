"use server";

import { blinkFetch } from "@/lib/blink/client";
import { actionError, repairSession } from "@/lib/blink/repairs-api";
import { toStats } from "@/lib/blink/types/repairs";
import type { RepairStats } from "@/lib/repair-stats";

/**
 * Figures computed by blink-server (`GET /pos/repairs/stats`). `tzOffsetMinutes` is the browser's
 * offset east of UTC, so daily bars follow the shop's clock rather than the server's.
 */
export async function getRepairStats(
  range: { from: Date; to: Date },
  tzOffsetMinutes = 0
): Promise<RepairStats | { error: string }> {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };

  const from = new Date(range.from);
  const to = new Date(range.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    return { error: "Invalid date range." };
  }
  try {
    const stats = await blinkFetch<Record<string, unknown>>("/pos/repairs/stats", {
      query: { from: from.toISOString(), to: to.toISOString(), tz_offset_minutes: Math.round(tzOffsetMinutes) },
    });
    return toStats(stats);
  } catch (error) {
    return actionError(error, "Failed to load repair statistics.");
  }
}
