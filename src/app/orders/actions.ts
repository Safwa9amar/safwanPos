"use server";

import { codeOf } from "@/lib/blink/error-code";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { AuthError, getPosSession, requirePosRole } from "@/lib/blink/session";
import type {
  ApiOrder,
  ApiOrderRiders,
  AssignMode,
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

type Failure = { error: string; code?: string; status?: number };

function fail(e: unknown): Failure {
  if (e instanceof BlinkApiError) return { error: e.message, code: codeOf(e), status: e.status };
  if (e instanceof AuthError) return { error: e.message, code: "forbidden", status: e.status };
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

// ─── Rider assignment (orders level: owner, manager, cashier) ───

const orderPath = (id: string) => `/merchant/orders/${encodeURIComponent(id)}`;

/** Blink riders + the store's own drivers who can take this order, as the server ranks them. */
export async function getOrderRiders(id: string): Promise<{ riders: ApiOrderRiders } | Failure> {
  try {
    await requirePosRole("cashier", "manager");
    return { riders: await blinkFetch<ApiOrderRiders>(`${orderPath(id)}/riders`) };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Ask a rider to deliver. A Blink rider (or an own driver with the app) is sent a REQUEST and the
 * order is theirs once they accept; an external driver without the app is assigned at once.
 * `riderId` omitted with mode `blink` = the server auto-matches the nearest available rider.
 */
export async function assignOrderRider(
  id: string,
  mode: AssignMode,
  riderId?: string
): Promise<{ order: OrderView } | Failure> {
  if (mode === "own" && !riderId) return { error: "Pick a rider.", code: "invalid" };
  try {
    await requirePosRole("cashier", "manager");
    const res = await blinkFetch<{ order: ApiOrder }>(`${orderPath(id)}/assign`, {
      method: "POST",
      body: { mode, ...(riderId ? { rider_id: riderId } : {}) },
    });
    return { order: toOrderView(res.order) };
  } catch (e) {
    return fail(e);
  }
}

/** Withdraw the rider request (pending, declined or expired) so the store can ask someone else. */
export async function cancelOrderOffer(id: string): Promise<{ order: OrderView } | Failure> {
  try {
    await requirePosRole("cashier", "manager");
    const res = await blinkFetch<{ order: ApiOrder }>(`${orderPath(id)}/offer`, { method: "DELETE" });
    return { order: toOrderView(res.order) };
  } catch (e) {
    return fail(e);
  }
}
