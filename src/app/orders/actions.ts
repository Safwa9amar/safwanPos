"use server";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { getPosSession } from "@/lib/blink/session";
import type {
  ApiOrder,
  ApiOrderDetail,
  ApiOrdersCount,
  OrderAction,
  OrdersScope,
  RejectReason,
} from "@/lib/blink/types/orders";
import {
  REJECT_REASONS,
  toOrderDetailView,
  toOrderView,
  type OrderDetailView,
  type OrderView,
} from "@/lib/orders";

// Online (Blink app) orders for this store. The POS token is accepted by the existing
// /merchant/orders* endpoints and scoped to the till's store, so no store id is sent.

type Failure = { error: string; code?: string };

function fail(e: unknown): Failure {
  if (e instanceof BlinkApiError) return { error: e.message, code: e.code };
  return { error: e instanceof Error ? e.message : "Unexpected error" };
}

export async function getOrders(scope: OrdersScope): Promise<{ orders: OrderView[] } | Failure> {
  try {
    const res = await blinkFetch<{ orders: ApiOrder[] }>("/merchant/orders", { query: { scope } });
    return { orders: res.orders.map(toOrderView) };
  } catch (e) {
    return fail(e);
  }
}

export async function getOrderDetail(id: string): Promise<{ order: OrderDetailView } | Failure> {
  try {
    const res = await blinkFetch<ApiOrderDetail>(`/merchant/orders/${encodeURIComponent(id)}`);
    return { order: toOrderDetailView(res) };
  } catch (e) {
    return fail(e);
  }
}

export async function actOnOrder(
  id: string,
  action: OrderAction,
  reason?: RejectReason
): Promise<{ ok: true } | Failure> {
  if (action === "reject" && !(reason && REJECT_REASONS.includes(reason))) {
    return { error: "A reason is required to reject an order." };
  }
  try {
    await blinkFetch(`/merchant/orders/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: { action, ...(action === "reject" ? { reason } : {}) },
    });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Badge numbers for the header/sidebar. Never throws; `null` = couldn't tell (keep the last value). */
export async function getOrdersCount(): Promise<ApiOrdersCount | null> {
  if (!(await getPosSession())) return null;
  try {
    return await blinkFetch<ApiOrdersCount>("/pos/orders/count");
  } catch {
    return null;
  }
}
