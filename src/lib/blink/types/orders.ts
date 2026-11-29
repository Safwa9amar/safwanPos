/** Wire types for the existing blink-server merchant order endpoints (`/merchant/orders*`) + `/pos/orders/count`. */

export type OrderMerchantStatus = "pending" | "accepted" | "ready" | "rejected";
export type RejectReason = "too_busy" | "out_of_stock" | "closing_soon" | "cannot_fulfil";
export type OrderAction = "accept" | "reject" | "ready" | "picked_up" | "delivered";
export type OrdersScope = "active" | "history";

export interface ApiOrderLine {
  name: string;
  quantity: number;
  unit_price: number;
  pack_id?: string;
  product_id?: string;
  pack_items?: { name: string; quantity: number; free_qty: number }[];
}

export interface ApiOrder {
  id: string;
  status: string;
  merchant_status: OrderMerchantStatus | null;
  merchant_reject_reason: RejectReason | null;
  delivery_mode: "blink" | "own" | null;
  type: string;
  items: ApiOrderLine[];
  subtotal: number;
  delivery_fee: number;
  discount: number;
  total: number;
  created_at: string;
  customer_name: string | null;
  rider_name: string | null;
  driver_name: string | null;
  offered_rider_name: string | null;
  offer_status: "pending" | "declined" | "expired" | null;
  has_pack: boolean;
  destination_address: string | null;
  // Rider request + assignment state (present on the enriched merchant order; optional for safety).
  rider_id?: string | null;
  store_driver_id?: string | null;
  rider_assigned_at?: string | null;
  offered_rider_id?: string | null;
  offered_driver_id?: string | null;
  offered_mode?: "own" | "blink" | null;
  offer_expires_at?: string | null;
  checkout_id?: string | null;
}

export interface ApiTimelineStep {
  key: "placed" | "accepted" | "prepared" | "rider_assigned" | "picked_up" | "delivered" | "canceled";
  at: string | null;
}

export interface ApiOrderDetail {
  order: ApiOrder;
  customer: { name: string; phone: string | null; orders_count: number } | null;
  rider: { name: string; phone: string | null } | null;
  driver: { name: string; phone: string | null } | null;
  contacts_hidden: boolean;
  timeline: ApiTimelineStep[];
}

export interface ApiOrdersCount {
  pending: number;
  active: number;
}

// ─── Rider assignment (GET …/{id}/riders, POST …/{id}/assign, DELETE …/{id}/offer) ───

export type AssignableRiderKind = "own_blink" | "external" | "blink";
export type AssignableRiderStatus = "available" | "busy" | "offline";

export interface ApiAssignableRider {
  /** store_driver id (own) or rider user id (blink). */
  id: string;
  kind: AssignableRiderKind;
  name: string;
  phone: string | null;
  avatar: string | null;
  vehicle_type: string | null;
  plate: string | null;
  deliveries: number;
  distance_km: number | null;
  eta_min: number | null;
  status: AssignableRiderStatus;
  requested: boolean;
  declined: boolean;
}

export interface ApiOrderRiders {
  own: ApiAssignableRider[];
  blink: ApiAssignableRider[];
  suggested: ApiAssignableRider | null;
}

export type AssignMode = "own" | "blink";
