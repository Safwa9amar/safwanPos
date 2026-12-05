import { describe, expect, it } from "vitest";

import {
  dateBucket,
  groupByBucket,
  matchesTab,
  notificationCta,
  notificationDirectHref,
  notificationVariant,
  payloadOf,
  unreadByTab,
} from "@/lib/notifications-page";

const n = (type: string, payload: Record<string, unknown> | null = null) => ({ type, payload });

describe("notificationVariant", () => {
  it("picks the detail layout by type, then payload.kind", () => {
    expect(notificationVariant(n("improvement"))).toBe("improvement");
    expect(notificationVariant(n("alert", { kind: "improvement" }))).toBe("improvement");
    expect(notificationVariant(n("alert", { kind: "pricing_flagged" }))).toBe("pricing_flagged");
    expect(notificationVariant(n("alert", { kind: "product_rejected" }))).toBe("product_rejected");
    expect(notificationVariant(n("alert", { kind: "price_accepted" }))).toBe("catalog_approved");
    expect(notificationVariant(n("alert", { kind: "pack_deactivated" }))).toBe("pack_flagged");
    expect(notificationVariant(n("alert", { kind: "store_rejected" }))).toBe("store_review");
    expect(notificationVariant(n("alert", { kind: "store_document_rejected" }))).toBe("store_documents");
    expect(notificationVariant(n("alert", { kind: "dues_reminder" }))).toBe("dues_reminder");
    expect(notificationVariant(n("alert", { kind: "low_stock" }))).toBe("low_stock");
    expect(notificationVariant(n("alert", { kind: "store_driver" }))).toBe("store_driver");
    expect(notificationVariant(n("alert", { kind: "store_access_request" }))).toBe("store_access_request");
  });
  it("falls back to generic", () => {
    expect(notificationVariant(n("alert"))).toBe("generic");
    expect(notificationVariant(n("order", { kind: "something_new" }))).toBe("generic");
  });
});

describe("till offline notifications", () => {
  it("open the sync centre or the review list, for any role, straight from the list", () => {
    for (const event of ["warned", "last_warning", "blocked", "synced"]) {
      const note = n("alert", { kind: "pos_offline", event });
      expect(notificationVariant(note)).toBe("pos_offline");
      expect(notificationCta(note, false)?.href).toBe("/settings/sync");
      expect(notificationDirectHref(note, false)).toBe("/settings/sync");
    }
    const review = n("alert", { kind: "pos_sync_review", event: "review" });
    expect(notificationCta(review, false)?.href).toBe("/settings/sync/review");
    expect(notificationDirectHref(review, true)).toBe("/settings/sync/review");
  });
});

describe("notificationCta (where the main button leads in the POS)", () => {
  it("opens the product's pricing for a flagged price, else the pricing list", () => {
    expect(notificationCta(n("alert", { kind: "pricing_flagged", product_id: "p1" }), true)?.href).toBe("/pricing/p1");
    expect(notificationCta(n("alert", { kind: "pricing_flagged" }), true)?.href).toBe("/pricing");
  });
  it("routes catalog and store decisions", () => {
    expect(notificationCta(n("alert", { kind: "product_approved" }), false)?.href).toBe("/inventory");
    expect(notificationCta(n("alert", { kind: "pack_approved" }), false)?.href).toBe("/packs");
    expect(notificationCta(n("alert", { kind: "pack_rejected" }), false)?.href).toBe("/packs");
    expect(notificationCta(n("alert", { kind: "store_rejected" }), false)?.href).toBe("/store");
    expect(notificationCta(n("alert", { kind: "store_document_rejected" }), false)?.href).toBe("/store?tab=documents");
    expect(notificationCta(n("alert", { kind: "low_stock" }), false)?.href).toBe("/inventory");
  });
  it("sends rider and customer requests to their pages", () => {
    expect(notificationCta(n("alert", { kind: "store_driver" }), false)?.href).toBe("/store/riders");
    expect(notificationCta(n("alert", { kind: "store_access_request" }), false)?.href).toBe("/store/customers");
  });
  it("keeps Blink Cash for the owner", () => {
    expect(notificationCta(n("alert", { kind: "dues_reminder" }), true)?.href).toBe("/blink-cash");
    expect(notificationCta(n("alert", { kind: "dues_reminder" }), false)).toBeNull();
  });
  it("follows an improvement's action_kind", () => {
    const imp = (p: Record<string, unknown>) => notificationCta(n("improvement", p), true)?.href;
    expect(imp({ action_kind: "pricing", product_ids: ["p9"] })).toBe("/pricing/p9");
    expect(imp({ action_kind: "pricing", product_ids: ["a", "b"] })).toBe("/pricing");
    expect(imp({ action_kind: "restock" })).toBe("/inventory");
    expect(imp({ action_kind: "bundle" })).toBe("/packs");
    expect(imp({ action_kind: "hours" })).toBe("/strategy");
    expect(imp({})).toBe("/strategy");
  });
  it("opens orders for an order notification and nothing for a plain alert", () => {
    expect(notificationCta(n("order"), true)?.href).toBe("/orders");
    expect(notificationCta(n("alert"), true)).toBeNull();
  });
});

describe("notificationDirectHref", () => {
  it("only staff decisions and dues skip the detail", () => {
    expect(notificationDirectHref(n("alert", { kind: "store_approved" }), true)).toBe("/store");
    expect(notificationDirectHref(n("alert", { kind: "pricing_flagged", product_id: "p1" }), true)).toBe("/pricing/p1");
    expect(notificationDirectHref(n("alert", { kind: "low_stock" }), true)).toBeNull();
    expect(notificationDirectHref(n("improvement", { action_kind: "pricing" }), true)).toBeNull();
    expect(notificationDirectHref(n("alert", { kind: "dues_reminder" }), false)).toBeNull();
  });
});

describe("tabs and unread counts", () => {
  it("sorts into the app's tabs", () => {
    expect(matchesTab({ type: "offer" }, "all")).toBe(false);
    expect(matchesTab({ type: "order" }, "all")).toBe(true);
    expect(matchesTab({ type: "security" }, "alerts")).toBe(true);
    expect(matchesTab({ type: "offer" }, "offers")).toBe(true);
    expect(matchesTab({ type: "improvement" }, "efficiency")).toBe(true);
  });
  it("counts unread per tab", () => {
    const list = [
      { type: "alert", is_unread: true },
      { type: "offer", is_unread: true },
      { type: "improvement", is_unread: true },
      { type: "order", is_unread: false },
    ];
    expect(unreadByTab(list)).toEqual({ all: 2, alerts: 1, offers: 1, efficiency: 1 });
  });
});

describe("day groups", () => {
  const now = new Date(2026, 10, 29, 15, 0, 0).getTime();
  const at = (d: Date) => d.toISOString();
  it("buckets by calendar day", () => {
    expect(dateBucket(at(new Date(2026, 10, 29, 1, 0)), now)).toBe("today");
    expect(dateBucket(at(new Date(2026, 10, 28, 23, 0)), now)).toBe("yesterday");
    expect(dateBucket(at(new Date(2026, 10, 20)), now)).toBe("recent");
    expect(dateBucket("garbage", now)).toBe("recent");
  });
  it("groups in display order and skips empty groups", () => {
    const list = [
      { id: 1, created_at: at(new Date(2026, 10, 10)) },
      { id: 2, created_at: at(new Date(2026, 10, 29, 9)) },
      { id: 3, created_at: at(new Date(2026, 10, 29, 8)) },
    ];
    const groups = groupByBucket(list, now);
    expect(groups.map((g) => g.bucket)).toEqual(["today", "recent"]);
    expect(groups[0].items.map((i) => i.id)).toEqual([2, 3]);
  });
});

describe("payloadOf", () => {
  it("drops values of the wrong type", () => {
    expect(payloadOf({ payload: { kind: 3, amount: "9", stock: 4, product_ids: ["a", 2] } })).toMatchObject({
      kind: undefined,
      amount: undefined,
      stock: 4,
      product_ids: ["a"],
    });
    expect(payloadOf({ payload: null }).kind).toBeUndefined();
  });
});
