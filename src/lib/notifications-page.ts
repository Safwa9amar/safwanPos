/*
 * The notifications page (the Blink app's merchant notifications): which tab a
 * notification belongs to, its day group, which detail variant it opens and
 * where its call to action leads in the POS. Pure, so it is unit-tested.
 * Port of the app's `merchantNotificationVariant` / `merchantNotificationHref` /
 * `improvementCta` (components/merchant/notifications/notification-targets.ts).
 */
import type { ApiNotification } from "@/lib/blink/types/store";

export type NotificationTab = "all" | "alerts" | "offers" | "efficiency";
export const NOTIFICATION_TABS: readonly NotificationTab[] = ["all", "alerts", "offers", "efficiency"];

type Typed = Pick<ApiNotification, "type" | "payload">;

/** What the server put in `payload` (a flat bag keyed by `kind`). */
export interface NotificationPayload {
  kind?: string;
  action_id?: string;
  action_kind?: string;
  store_id?: string;
  store_name?: string;
  impact?: string;
  product_ids?: string[];
  product_id?: string;
  pack_id?: string;
  suggested_price?: number | null;
  price?: number;
  note?: string | null;
  document?: string;
  amount?: number;
  stock?: number;
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const numOf = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** A typed view of `payload` (anything of the wrong type is dropped). */
export function payloadOf(n: Pick<ApiNotification, "payload">): NotificationPayload {
  const p = n.payload ?? {};
  return {
    kind: str(p.kind),
    action_id: str(p.action_id),
    action_kind: str(p.action_kind),
    store_id: str(p.store_id),
    store_name: str(p.store_name),
    impact: str(p.impact),
    product_ids: Array.isArray(p.product_ids) ? p.product_ids.filter((x): x is string => typeof x === "string") : undefined,
    product_id: str(p.product_id),
    pack_id: str(p.pack_id),
    suggested_price: p.suggested_price === null ? null : numOf(p.suggested_price),
    price: numOf(p.price),
    note: str(p.note) ?? null,
    document: str(p.document),
    amount: numOf(p.amount),
    stock: numOf(p.stock),
  };
}

// ─── Tabs ─────────────────────────────────────────────────────────────

/** All = everything but offers; Alerts = alert + security; Offers; Efficiency = improvement. */
export function matchesTab(n: Pick<ApiNotification, "type">, tab: NotificationTab): boolean {
  switch (tab) {
    case "alerts":
      return n.type === "alert" || n.type === "security";
    case "offers":
      return n.type === "offer";
    case "efficiency":
      return n.type === "improvement";
    default:
      return n.type !== "offer";
  }
}

/** Unread count per tab, over the loaded notifications. */
export function unreadByTab(list: Pick<ApiNotification, "type" | "is_unread">[]): Record<NotificationTab, number> {
  const out: Record<NotificationTab, number> = { all: 0, alerts: 0, offers: 0, efficiency: 0 };
  for (const n of list) {
    if (!n.is_unread) continue;
    for (const tab of NOTIFICATION_TABS) if (matchesTab(n, tab)) out[tab] += 1;
  }
  return out;
}

// ─── Day groups ───────────────────────────────────────────────────────

export type DateBucket = "today" | "yesterday" | "recent";
const DAY_MS = 24 * 60 * 60 * 1000;

/** The app's buckets: today, yesterday, everything older is "recent". */
export function dateBucket(iso: string, now: number = Date.now()): DateBucket {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "recent";
  const d = new Date(now);
  const startOfToday = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  if (t >= startOfToday) return "today";
  if (t >= startOfToday - DAY_MS) return "yesterday";
  return "recent";
}

/** Groups in display order (today, yesterday, recent), skipping empty ones; keeps the list's order inside. */
export function groupByBucket<T extends Pick<ApiNotification, "created_at">>(
  list: T[],
  now: number = Date.now()
): { bucket: DateBucket; items: T[] }[] {
  const map = new Map<DateBucket, T[]>();
  for (const n of list) {
    const b = dateBucket(n.created_at, now);
    map.set(b, [...(map.get(b) ?? []), n]);
  }
  return (["today", "yesterday", "recent"] as const).flatMap((bucket) => {
    const items = map.get(bucket);
    return items ? [{ bucket, items }] : [];
  });
}

// ─── Detail variant ───────────────────────────────────────────────────

export type NotificationVariant =
  | "improvement"
  | "pricing_flagged"
  | "product_rejected"
  | "catalog_approved"
  | "pack_flagged"
  | "store_review"
  | "store_documents"
  | "dues_reminder"
  | "low_stock"
  | "pos_offline"
  | "pos_sync_review"
  | "store_driver"
  | "store_access_request"
  | "generic";

const STORE_REVIEW_KINDS = new Set(["store_approved", "store_rejected", "store_deactivated"]);
const STORE_DOCUMENT_KINDS = new Set(["store_document_rejected", "store_documents_verified"]);

/** Which detail layout a notification opens (by `type`, then `payload.kind`). */
export function notificationVariant(n: Typed): NotificationVariant {
  const kind = str(n.payload?.kind);
  if (n.type === "improvement" || kind === "improvement") return "improvement";
  switch (kind) {
    case "pricing_flagged":
    case "product_rejected":
    case "low_stock":
    case "pos_offline":
    case "pos_sync_review":
    case "store_driver":
    case "store_access_request":
    case "dues_reminder":
      return kind;
    case "product_approved":
    case "price_accepted":
    case "pack_approved":
      return "catalog_approved";
    case "pack_rejected":
    case "pack_deactivated":
      return "pack_flagged";
    default:
      if (kind && STORE_REVIEW_KINDS.has(kind)) return "store_review";
      if (kind && STORE_DOCUMENT_KINDS.has(kind)) return "store_documents";
      return "generic";
  }
}

/** Staff decisions + dues reminders open the screen they are about straight from the list. */
const DIRECT_KINDS = new Set([
  "product_approved",
  "product_rejected",
  "price_accepted",
  "pricing_flagged",
  "pack_approved",
  "pack_rejected",
  "pack_deactivated",
  "store_approved",
  "store_rejected",
  "store_deactivated",
  "store_document_rejected",
  "store_documents_verified",
  "dues_reminder",
  "pos_offline",
  "pos_sync_review",
]);

// ─── Call to action ───────────────────────────────────────────────────

export interface NotificationCta {
  href: string;
  /** i18n key of the button label. */
  labelKey: string;
}

/** The Documents tab of the store page (the app's `storeDocumentsHref`). */
export const STORE_DOCUMENTS_HREF = "/store?tab=documents";

function improvementCta(p: NotificationPayload): NotificationCta {
  const single = p.product_ids?.length === 1 ? p.product_ids[0] : undefined;
  switch (p.action_kind) {
    case "pricing":
      return { href: single ? `/pricing/${single}` : "/pricing", labelKey: "account.notif.improvement.cta.pricing" };
    case "restock":
      return { href: "/inventory", labelKey: "account.notif.improvement.cta.restock" };
    case "photos":
      return { href: "/inventory", labelKey: "account.notif.improvement.cta.photos" };
    case "catalog":
      return { href: "/inventory", labelKey: "account.notif.improvement.cta.catalog" };
    case "bundle":
      return { href: "/packs", labelKey: "account.notif.improvement.cta.bundle" };
    default:
      return { href: "/strategy", labelKey: "account.notif.improvement.cta.strategy" };
  }
}

/**
 * Where the notification's main button leads in the POS, or null when there is nothing to open.
 * `isOwner`: Blink Cash and dues are the owner's only.
 */
export function notificationCta(n: Typed, isOwner: boolean): NotificationCta | null {
  const p = payloadOf(n);
  switch (notificationVariant(n)) {
    case "improvement":
      return improvementCta(p);
    case "pricing_flagged":
      return { href: p.product_id ? `/pricing/${p.product_id}` : "/pricing", labelKey: "account.notif.detail.review_pricing" };
    case "product_rejected":
      return { href: "/inventory", labelKey: "account.notif.detail.edit_product" };
    case "catalog_approved":
      if (p.kind === "pack_approved") return { href: "/packs", labelKey: "account.notif.detail.view_pack" };
      if (p.kind === "price_accepted" && p.product_id) return { href: `/pricing/${p.product_id}`, labelKey: "account.notif.detail.view_price" };
      return { href: "/inventory", labelKey: "account.notif.detail.view_product" };
    case "pack_flagged":
      return { href: "/packs", labelKey: "account.notif.detail.fix_pack" };
    case "store_review":
      return { href: "/store", labelKey: p.kind === "store_approved" ? "account.notif.detail.view_store" : "account.notif.detail.fix_store" };
    case "store_documents":
      return { href: STORE_DOCUMENTS_HREF, labelKey: "account.notif.detail.view_documents" };
    case "dues_reminder":
      return isOwner ? { href: "/blink-cash", labelKey: "account.notif.detail.open_blink_cash" } : null;
    case "low_stock":
      return { href: "/inventory", labelKey: "account.notif.detail.update_stock" };
    case "pos_offline":
      return { href: "/settings/sync", labelKey: "offline.notif.open_sync" };
    case "pos_sync_review":
      return { href: "/settings/sync/review", labelKey: "offline.notif.open_review" };
    case "store_driver":
      return { href: "/store/riders", labelKey: "account.notif.detail.manage_riders" };
    case "store_access_request":
      return { href: "/store/customers", labelKey: "account.notif.detail.manage_customers" };
    default:
      return n.type === "order" ? { href: "/orders", labelKey: "account.notif.detail.view_orders" } : null;
  }
}

/** The screen a row opens straight from the list (staff decisions, dues); null = open the detail. */
export function notificationDirectHref(n: Typed, isOwner: boolean): string | null {
  const kind = str(n.payload?.kind);
  if (!kind || !DIRECT_KINDS.has(kind)) return null;
  return notificationCta(n, isOwner)?.href ?? null;
}
