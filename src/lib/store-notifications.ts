import type { ApiNotification } from "@/lib/blink/types/store";

/*
 * Merchant notifications in the POS. blink-server already writes the title /
 * body in en / fr / ar (`content_*`), so the POS only picks the language and
 * decides which POS page a notification opens (by `type` / `payload.kind`).
 */

export type NotificationLang = "en" | "fr" | "ar";

/** The notification's title / body in `lang`, falling back to the canonical (English) copy. */
export function notificationCopy(
  n: Pick<ApiNotification, "title" | "description" | "content_eng" | "content_fr" | "content_ar">,
  lang: NotificationLang
): { title: string; description: string } {
  const copy = lang === "fr" ? n.content_fr : lang === "ar" ? n.content_ar : n.content_eng;
  return {
    title: copy?.title?.trim() || n.title,
    description: copy?.description?.trim() || n.description,
  };
}

export function notificationKind(n: Pick<ApiNotification, "payload">): string | null {
  const k = n.payload?.kind;
  return typeof k === "string" ? k : null;
}

export type NotificationTarget = { href: string } | { app: true } | null;

/**
 * The POS page a notification opens. `{ app: true }` = handled in the Blink
 * app only (Blink Cash dues, riders); null = nothing to open.
 */
export function notificationTarget(n: Pick<ApiNotification, "type" | "payload">): NotificationTarget {
  const kind = notificationKind(n);
  if (kind) {
    if (kind === "low_stock" || kind.startsWith("product_") || kind === "pricing_flagged" || kind === "price_accepted") {
      return { href: "/inventory" };
    }
    if (kind === "pos_offline") return { href: "/settings/sync" };
    if (kind === "pos_sync_review") return { href: "/settings/sync/review" };
    if (kind.startsWith("pack_")) return { href: "/packs" };
    if (kind.startsWith("store_")) return { href: "/store" };
    if (kind === "dues_reminder") return { app: true };
  }
  switch (n.type) {
    case "order":
      return { href: "/orders" };
    case "improvement":
      return { href: "/strategy" };
    default:
      return null;
  }
}

/** "5" -> "5", 120 -> "99+". */
export const badgeLabel = (n: number) => (n > 99 ? "99+" : String(n));

/** Compact relative time for the list ("now", "5m", "3h", "2d"); older -> null (show a date). */
export function relativeAge(iso: string, now: number = Date.now()): { unit: "now" | "m" | "h" | "d"; value: number } | null {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const m = Math.floor(diff / 60_000);
  if (m < 1) return { unit: "now", value: 0 };
  if (m < 60) return { unit: "m", value: m };
  const h = Math.floor(m / 60);
  if (h < 24) return { unit: "h", value: h };
  const d = Math.floor(h / 24);
  return d < 7 ? { unit: "d", value: d } : null;
}
