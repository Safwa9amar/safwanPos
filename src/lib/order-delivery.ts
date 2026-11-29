import type { ApiAssignableRider, ApiOrderRiders } from "@/lib/blink/types/orders";
import type { OrderView } from "@/lib/orders";

/**
 * Rider handshake, same rules as the Blink merchant app (hooks/merchant-order-stage.ts) and
 * blink-server src/lib/rider-offer.ts: a rider with the app is only SENT A REQUEST; the order is
 * theirs once they accept. Until then it stays `searching` with no rider.
 */

const UNASSIGNED = new Set(["processing", "searching"]);
const CLOSED = new Set(["delivered", "canceled", "merchant_rejected"]);
/** Where an own-driver order can be handed over at the counter (server PICKUP_FROM). */
const PICKUP_FROM = new Set(["heading_to_store", "preparation", "pickup"]);

type DeliveryFields = Pick<OrderView, "status" | "merchantStatus" | "riderAssignedAt" | "offer">;

export type DeliveryPhase =
  /** Nothing to do yet (not accepted / prepared) or no delivery to manage. */
  | "none"
  /** Prepared, no rider and no live request: pick one. */
  | "assign"
  /** A request is waiting for the rider's answer. */
  | "awaiting_rider"
  /** A rider holds the order. */
  | "tracking"
  | "closed";

export const isOrderClosed = (o: Pick<OrderView, "status">) => CLOSED.has(o.status);

export function hasRiderAssigned(o: Pick<OrderView, "status" | "riderAssignedAt">): boolean {
  return !!o.riderAssignedAt || !UNASSIGNED.has(o.status);
}

/** The request waits for an answer: unassigned, `pending`, deadline not passed on this clock. */
export function hasPendingRequest(o: DeliveryFields, now = Date.now()): boolean {
  if (o.status !== "searching" || o.riderAssignedAt) return false;
  if (o.offer?.status !== "pending" || !o.offer.expiresAt) return false;
  const at = Date.parse(o.offer.expiresAt);
  return Number.isFinite(at) && at > now;
}

export function deliveryPhase(o: DeliveryFields, now = Date.now()): DeliveryPhase {
  if (isOrderClosed(o)) return "closed";
  if (o.merchantStatus !== "ready" && o.merchantStatus !== "accepted") return "none";
  // A Blink rider may claim an accepted order from the open pool before it is packed.
  if (hasRiderAssigned(o)) return "tracking";
  if (o.merchantStatus !== "ready") return "none";
  return hasPendingRequest(o, now) ? "awaiting_rider" : "assign";
}

export interface RiderRequestNotice {
  kind: "declined" | "expired";
  name: string | null;
}

/** Why the order is back to "pick a rider": the rider declined or let the request run out. */
export function riderRequestNotice(o: DeliveryFields, now = Date.now()): RiderRequestNotice | null {
  if (deliveryPhase(o, now) !== "assign") return null;
  switch (o.offer?.status) {
    case "declined":
      return { kind: "declined", name: o.offer.riderName };
    case "expired":
    case "pending":
      return { kind: "expired", name: o.offer.riderName };
    default:
      return null;
  }
}

/**
 * The merchant hands over / delivers the order himself: his own driver without the app
 * (an external driver), so `riderId` is null. App drivers report every step themselves.
 */
export function merchantDrives(o: Pick<OrderView, "deliveryMode" | "riderId" | "status">): boolean {
  return o.deliveryMode === "own" && !o.riderId;
}
export const canMarkPickedUp = (o: Pick<OrderView, "deliveryMode" | "riderId" | "status">) =>
  merchantDrives(o) && PICKUP_FROM.has(o.status);
export const canMarkDelivered = (o: Pick<OrderView, "deliveryMode" | "riderId" | "status">) =>
  merchantDrives(o) && o.status === "on_the_way";

/** "1:42": time left until a deadline, rounded up to the second. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Next refetch delay: the regular poll, or just after a pending request's deadline when sooner. */
export function refetchDelay(deadline: number | null, now: number, pollMs: number): number {
  if (deadline == null) return pollMs;
  return Math.min(pollMs, Math.max(1_000, deadline - now + 500));
}

export type RiderRequestErrorKey =
  | "busy"
  | "offline"
  | "none_available"
  | "has_rider"
  | "already_waiting"
  | "withdraw_first"
  | "changed";

const REQUEST_ERRORS: readonly (readonly [number, string, RiderRequestErrorKey])[] = [
  [400, "This rider is busy", "busy"],
  [400, "This rider is offline", "offline"],
  [400, "No Blink rider available", "none_available"],
  [400, "Order already has a rider", "has_rider"],
  [409, "Already waiting for this rider", "already_waiting"],
  [409, "Withdraw your request to this rider", "withdraw_first"],
  [409, "Order changed", "changed"],
];

/** The known reason a rider request failed (so it can be worded in the UI language), else null. */
export function riderRequestErrorKey(status: number | undefined, message: string | undefined): RiderRequestErrorKey | null {
  if (!message) return null;
  return REQUEST_ERRORS.find(([s, start]) => s === status && message.startsWith(start))?.[2] ?? null;
}

/** Has this rider got the order's live request? */
export function isAsked(r: ApiAssignableRider, order: Pick<OrderView, "offer"> & DeliveryFields, now = Date.now()): boolean {
  if (!hasPendingRequest(order, now)) return false;
  return r.requested || r.id === order.offer?.riderId || r.id === order.offer?.driverId;
}

export const canRequestRider = (r: ApiAssignableRider, asked: boolean) => r.status === "available" && !asked;

/** Own riders first by availability then distance, like the app's list. */
export function sortOwnRiders(list: ApiAssignableRider[]): ApiAssignableRider[] {
  const rank = { available: 0, busy: 1, offline: 2 } as const;
  return [...list].sort(
    (a, b) => rank[a.status] - rank[b.status] || (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity)
  );
}

/** Suggested rider first, then the other available Blink riders (the app's Find-a-rider list). */
export function blinkCandidates(res: ApiOrderRiders): { suggested: ApiAssignableRider | null; others: ApiAssignableRider[] } {
  const others = res.blink.filter((r) => r.status === "available" && r.id !== res.suggested?.id);
  return { suggested: res.suggested, others };
}
