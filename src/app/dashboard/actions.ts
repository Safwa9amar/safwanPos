"use server";

import { codeOf } from "@/lib/blink/error-code";
import { blinkFetch } from "@/lib/blink/client";
import { AuthError, requirePermission, requireTenantId } from "@/lib/blink/session";
import { actionError } from "@/lib/blink/suppliers-api";
import {
  type ApiDashboardResponse,
  type DashPeriod,
  parsePeriod,
  type StoreDashboardData,
  toStoreDashboard,
} from "@/lib/blink/types/dashboard";

/**
 * Store dashboard — `GET /merchant/dashboard` for the till's store (owner / manager). The store id
 * always comes from the session, so a manager cannot read another store.
 */

type Failure = { error: string; code?: string };

export async function getStoreDashboard(period: DashPeriod): Promise<{ data: StoreDashboardData } | Failure> {
  try {
    await requirePermission({ all: ["reports", "see_costs"] });
    const storeId = await requireTenantId();
    const p = parsePeriod(period);
    const res = await blinkFetch<ApiDashboardResponse>("/merchant/dashboard", {
      query: { store_id: storeId, period: p },
    });
    return { data: toStoreDashboard(p, res) };
  } catch (e) {
    if (e instanceof AuthError) return { error: e.message, code: "forbidden" };
    const message = actionError(e, "Something went wrong. Please try again.");
    return { error: message, code: codeOf(e) };
  }
}
