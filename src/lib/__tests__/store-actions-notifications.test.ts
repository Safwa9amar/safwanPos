import { describe, expect, it } from "vitest";

import type { ApiRequiredAction } from "@/lib/blink/types/store";
import { badgeLabel, notificationCopy, notificationTarget, relativeAge } from "@/lib/store-notifications";
import {
  groupBySeverity,
  parseStoreTab,
  requiredActionTarget,
  toRequiredAction,
} from "@/lib/store-required-actions";

describe("notificationTarget", () => {
  const n = (type: string, kind?: string) => ({ type, payload: kind ? { kind } : null });

  it("routes by payload.kind", () => {
    expect(notificationTarget(n("alert", "low_stock"))).toEqual({ href: "/inventory" });
    expect(notificationTarget(n("alert", "product_rejected"))).toEqual({ href: "/inventory" });
    expect(notificationTarget(n("alert", "pricing_flagged"))).toEqual({ href: "/inventory" });
    expect(notificationTarget(n("alert", "pack_deactivated"))).toEqual({ href: "/packs" });
    expect(notificationTarget(n("alert", "store_approved"))).toEqual({ href: "/store" });
    expect(notificationTarget(n("alert", "store_deactivated"))).toEqual({ href: "/store" });
    expect(notificationTarget(n("alert", "dues_reminder"))).toEqual({ app: true });
  });

  it("opens the sync pages for till offline and review notifications", () => {
    expect(notificationTarget(n("alert", "pos_offline"))).toEqual({ href: "/settings/sync" });
    expect(notificationTarget(n("alert", "pos_sync_review"))).toEqual({ href: "/settings/sync/review" });
  });

  it("falls back to the type", () => {
    expect(notificationTarget(n("order"))).toEqual({ href: "/orders" });
    expect(notificationTarget(n("improvement"))).toEqual({ href: "/strategy" });
    expect(notificationTarget(n("alert"))).toBeNull();
    expect(notificationTarget(n("news"))).toBeNull();
  });
});

describe("notificationCopy", () => {
  const base = {
    title: "T",
    description: "D",
    content_eng: { title: "Te", description: "De" },
    content_fr: { title: "Tf", description: "Df" },
    content_ar: null,
  };
  it("picks the language and falls back to the canonical copy", () => {
    expect(notificationCopy(base, "fr")).toEqual({ title: "Tf", description: "Df" });
    expect(notificationCopy(base, "en").title).toBe("Te");
    expect(notificationCopy(base, "ar")).toEqual({ title: "T", description: "D" });
  });
});

describe("badge and age", () => {
  it("caps the badge", () => {
    expect(badgeLabel(5)).toBe("5");
    expect(badgeLabel(120)).toBe("99+");
  });
  it("buckets the age", () => {
    const now = Date.parse("2026-11-29T12:00:00Z");
    expect(relativeAge("2026-11-29T11:59:50Z", now)).toEqual({ unit: "now", value: 0 });
    expect(relativeAge("2026-11-29T11:30:00Z", now)).toEqual({ unit: "m", value: 30 });
    expect(relativeAge("2026-11-29T09:00:00Z", now)).toEqual({ unit: "h", value: 3 });
    expect(relativeAge("2026-11-27T12:00:00Z", now)).toEqual({ unit: "d", value: 2 });
    expect(relativeAge("2026-11-01T12:00:00Z", now)).toBeNull();
  });
});

describe("required actions", () => {
  const api = (kind: ApiRequiredAction["kind"], severity: ApiRequiredAction["severity"]): ApiRequiredAction => ({
    id: kind,
    kind,
    severity,
    status: "todo",
    store_id: "s1",
    params: { store_name: " Shop ", count: 2, documents: ["nif", { key: "nis", reason: " bad scan " }] },
  });

  it("maps the wire shape", () => {
    const v = toRequiredAction(api("store_documents_rejected", "blocking"));
    expect(v.storeName).toBe("Shop");
    expect(v.documents).toEqual([
      { key: "nif", reason: null },
      { key: "nis", reason: "bad scan" },
    ]);
  });

  it("groups blocking first and drops empty groups", () => {
    const groups = groupBySeverity(
      [api("pin_not_set", "info"), api("no_products", "blocking"), api("hours_not_set", "info")].map(toRequiredAction)
    );
    expect(groups.map((g) => g.severity)).toEqual(["blocking", "info"]);
    expect(groups[1].actions.map((a) => a.kind)).toEqual(["pin_not_set", "hours_not_set"]);
  });

  it("sends each action to the POS screen that fixes it", () => {
    expect(requiredActionTarget({ kind: "hours_not_set" })).toEqual({ href: "/store?tab=hours" });
    expect(requiredActionTarget({ kind: "store_documents_missing" })).toEqual({ href: "/store?tab=documents" });
    expect(requiredActionTarget({ kind: "store_rejected" })).toEqual({ href: "/store?tab=overview" });
    expect(requiredActionTarget({ kind: "no_products" })).toEqual({ href: "/inventory" });
    expect(requiredActionTarget({ kind: "packs_rejected" })).toEqual({ href: "/packs" });
    expect(requiredActionTarget({ kind: "dues_outstanding" })).toEqual({ app: true });
    expect(requiredActionTarget({ kind: "pin_not_set" })).toEqual({ app: true });
    expect(requiredActionTarget({ kind: "something_new" as never })).toBeNull();
  });

  it("parses the tab param", () => {
    expect(parseStoreTab("hours")).toBe("hours");
    expect(parseStoreTab(["delivery"])).toBe("delivery");
    expect(parseStoreTab("nope")).toBe("overview");
    expect(parseStoreTab(undefined)).toBe("overview");
  });
});
