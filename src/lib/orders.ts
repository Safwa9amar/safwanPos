import type {
  ApiOrder,
  ApiOrderDetail,
  ApiOrderLine,
  ApiTimelineStep,
  OrderMerchantStatus,
  RejectReason,
} from "@/lib/blink/types/orders";

/** Reject reasons offered to the merchant. `too_busy` hands the order to a Blink shopper. */
export const REJECT_REASONS: RejectReason[] = ["too_busy", "out_of_stock", "closing_soon", "cannot_fulfil"];

/** Stage the order card shows, derived from the order status + the merchant's own status. */
export type OrderStage =
  | "pending"
  | "accepted"
  | "ready"
  | "in_delivery"
  | "delivered"
  | "rejected"
  | "canceled";

export interface OrderLineView {
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  packItems: { name: string; quantity: number; freeQty: number }[];
}

export interface OrderView {
  id: string;
  /** Short reference, same as the merchant app ("#A1B2C3"). */
  ref: string;
  stage: OrderStage;
  merchantStatus: OrderMerchantStatus | null;
  rejectReason: RejectReason | null;
  deliveryMode: "blink" | "own" | null;
  customerName: string | null;
  riderName: string | null;
  items: OrderLineView[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
  createdAt: string;
  address: string | null;
  hasPack: boolean;
  /** Raw delivery status (processing, searching, heading_to_store, …). */
  status: string;
  /** A Blink rider / app driver holds the order. Null for an external driver (no app) or nobody. */
  riderId: string | null;
  riderAssignedAt: string | null;
  /** The store's rider request while the order waits for a rider. */
  offer: OrderOfferView | null;
  /** Part of a multi-store checkout. */
  isCheckout: boolean;
}

export interface OrderOfferView {
  status: "pending" | "declined" | "expired";
  riderId: string | null;
  driverId: string | null;
  riderName: string | null;
  mode: "own" | "blink" | null;
  /** Answer deadline (ISO, server clock) while pending. */
  expiresAt: string | null;
}

export interface OrderDetailView extends OrderView {
  customerPhone: string | null;
  customerOrders: number;
  contactsHidden: boolean;
  /** The rider or own driver on the delivery (phone hidden once contacts are). */
  deliverer: { name: string; phone: string | null } | null;
  timeline: ApiTimelineStep[];
}

export const orderRef = (id: string) => `#${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

const IN_DELIVERY = new Set(["heading_to_store", "preparation", "pickup", "on_the_way"]);

export function orderStage(status: string, merchantStatus: OrderMerchantStatus | null): OrderStage {
  if (status === "delivered") return "delivered";
  if (status === "merchant_rejected") return "rejected";
  if (status === "canceled") return "canceled";
  if (merchantStatus === "rejected") return "rejected";
  if (!merchantStatus || merchantStatus === "pending") return "pending";
  if (IN_DELIVERY.has(status)) return "in_delivery";
  return merchantStatus === "ready" ? "ready" : "accepted";
}

export function toLineView(line: ApiOrderLine): OrderLineView {
  return {
    name: line.name,
    quantity: line.quantity,
    unitPrice: line.unit_price,
    lineTotal: Math.round(line.quantity * line.unit_price * 100) / 100,
    packItems: (line.pack_items ?? []).map((p) => ({ name: p.name, quantity: p.quantity, freeQty: p.free_qty })),
  };
}

export function toOrderView(o: ApiOrder): OrderView {
  const items = (o.items ?? []).map(toLineView);
  return {
    id: o.id,
    ref: orderRef(o.id),
    stage: orderStage(o.status, o.merchant_status),
    merchantStatus: o.merchant_status,
    rejectReason: o.merchant_reject_reason,
    deliveryMode: o.delivery_mode,
    customerName: o.customer_name,
    riderName: o.rider_name ?? o.driver_name,
    items,
    itemCount: items.reduce((n, i) => n + i.quantity, 0),
    subtotal: o.subtotal,
    deliveryFee: o.delivery_fee,
    discount: o.discount,
    total: o.total,
    createdAt: o.created_at,
    address: o.destination_address,
    hasPack: o.has_pack,
    status: o.status,
    riderId: o.rider_id ?? null,
    riderAssignedAt: o.rider_assigned_at ?? null,
    offer: o.offer_status
      ? {
          status: o.offer_status,
          riderId: o.offered_rider_id ?? null,
          driverId: o.offered_driver_id ?? null,
          riderName: o.offered_rider_name ?? null,
          mode: o.offered_mode ?? null,
          expiresAt: o.offer_expires_at ?? null,
        }
      : null,
    isCheckout: !!o.checkout_id,
  };
}

export function toOrderDetailView(d: ApiOrderDetail): OrderDetailView {
  return {
    ...toOrderView(d.order),
    customerName: d.customer?.name ?? d.order.customer_name,
    customerPhone: d.contacts_hidden ? null : (d.customer?.phone ?? null),
    customerOrders: d.customer?.orders_count ?? 0,
    contactsHidden: d.contacts_hidden,
    deliverer: d.rider ?? d.driver ?? null,
    timeline: d.timeline,
  };
}
