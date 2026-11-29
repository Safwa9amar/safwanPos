import { describe, expect, it } from "vitest";

import {
  comparisonRows,
  ctaHref,
  formatMetric,
  leaderboard,
  orderTabs,
  parsePeriod,
  toGlobalDashboard,
  toInStoreView,
  toStoreDashboard,
  type GlobalStoreRow,
} from "../types/dashboard";
import {
  buildCreateBody,
  canSwitchTo,
  CreateStoreSchema,
  emptyDraft,
  firstInvalidStep,
  parseCoord,
  planUploads,
  sortStores,
  stepErrors,
  storeReview,
  toDraft,
  emptyText,
  toStoreCard,
  type ApiOwnedStore,
  type CreateStoreDraft,
} from "../types/stores";
import { createDefaultHours, normalizeHours } from "@/lib/store-hours";

const draft = (patch: Partial<CreateStoreDraft> = {}): CreateStoreDraft => ({
  ...emptyDraft(createDefaultHours()),
  name: "Epicerie Yacine",
  category: "grocery",
  ...patch,
});

describe("storeReview / switching", () => {
  it("reads Blink's verdict like the app", () => {
    expect(storeReview({ status: "active", review_note: "stale" })).toEqual({ state: "live", note: null });
    expect(storeReview({ status: "under_review", review_note: null }).state).toBe("in_review");
    expect(storeReview({ status: "under_review", review_note: " fix NIF " })).toEqual({ state: "resubmitted", note: "fix NIF" });
    expect(storeReview({ status: "inactive", review_note: "blurry" })).toEqual({ state: "on_hold", note: "blurry" });
    expect(storeReview({ status: "inactive", review_note: "  " }).state).toBe("hidden");
  });
  it("only an active store can hold the till", () => {
    expect(canSwitchTo({ status: "active" })).toBe(true);
    expect(canSwitchTo({ status: "under_review" })).toBe(false);
    expect(canSwitchTo({ status: "inactive" })).toBe(false);
  });
  it("puts the current store first, then the primary one, then by name", () => {
    const rows = [
      { id: "b", isPrimary: false, name: "B" },
      { id: "c", isPrimary: true, name: "C" },
      { id: "a", isPrimary: false, name: "A" },
    ];
    expect(sortStores(rows, "a").map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(sortStores(rows, "zzz").map((r) => r.id)).toEqual(["c", "a", "b"]);
  });
  it("maps a store row to a card (live open state only for active stores)", () => {
    const base = {
      id: "s1", name: "Shop", logo: null, image: "", phone: "0555", whatsapp: null, location: "12 rue X", city: "Alger", wilaya: "Alger",
      status: "active", review_note: null, is_open: true, manual_override: true, hours: null, rating: "4.5", review_count: 3,
      is_primary: true, visibility: "private", total_sales: "1200.5", orders_count: 7, customers_count: 2, requests_count: 0,
    } as unknown as ApiOwnedStore;
    const card = toStoreCard(base);
    expect(card).toMatchObject({ rating: 4.5, totalSales: 1200.5, ordersCount: 7, isPrivate: true, canSwitch: true, open: true, openForced: true });
    // The city is not repeated when the street line and the wilaya say the same thing.
    expect(card.address).toBe("12 rue X, Alger");
    expect(toStoreCard({ ...base, status: "under_review" }).open).toBeNull();
  });
});

describe("create-store wizard validation", () => {
  it("requires the name and the category (basic step)", () => {
    expect(stepErrors(draft({ name: "  " }), "basic")).toEqual({ name: "name_required" });
    expect(stepErrors(draft({ category: "" }), "basic")).toEqual({ category: "category_required" });
    expect(stepErrors(draft(), "basic")).toEqual({});
  });
  it("accepts an empty contact email but rejects a malformed one", () => {
    expect(stepErrors(draft({ email: "" }), "contact")).toEqual({});
    expect(stepErrors(draft({ email: "nope" }), "contact")).toEqual({ email: "email_invalid" });
  });
  it("needs both coordinates or none, in range", () => {
    expect(stepErrors(draft(), "location")).toEqual({});
    expect(stepErrors(draft({ latitude: 36.7, longitude: 3.05 }), "location")).toEqual({});
    expect(stepErrors(draft({ latitude: 36.7 }), "location")).toEqual({ longitude: "coords_pair" });
    expect(stepErrors(draft({ latitude: 120, longitude: 3 }), "location")).toEqual({ latitude: "coord_invalid" });
  });
  it("validates the opening hours with the shared rules", () => {
    const hours = createDefaultHours();
    hours.sun.shifts = [{ open: "10:00", close: "10:00" }];
    expect(stepErrors(draft({ hours }), "hours")).toEqual({ hours: "same_time", hoursDay: "sun" });
  });
  it("finds the first step to fix", () => {
    expect(firstInvalidStep(draft())).toBeNull();
    expect(firstInvalidStep(draft({ name: "", email: "bad" }))).toBe("basic");
    expect(firstInvalidStep(draft({ email: "bad" }))).toBe("contact");
  });
  it("parses typed coordinates", () => {
    expect(parseCoord(" 36,75 ")).toBe(36.75);
    expect(parseCoord("")).toBeNull();
    expect(parseCoord("abc")).toBeNull();
  });
  it("rebuilds a draft from the form text and the rest of the state", () => {
    const d = toDraft({ ...emptyText(), name: "A", category: "bakery", latitude: "36,5", longitude: "3" }, {
      ...emptyDraft(createDefaultHours()),
    });
    expect(d).toMatchObject({ name: "A", category: "bakery", latitude: 36.5, longitude: 3 });
  });
});

describe("create-store upload plan and body", () => {
  it("uses the cover, else the main photo, as the store image; the others go to the gallery", () => {
    const d = draft({
      photos: [
        { id: "p1", dataUrl: "data:image/jpeg;base64,AAA" },
        { id: "p2", dataUrl: "data:image/jpeg;base64,BBB" },
      ],
      mainPhotoId: "p2",
      logo: "data:image/jpeg;base64,LOGO",
      registerFront: "data:image/jpeg;base64,FRONT",
    });
    const plan = planUploads(d);
    expect(plan.map((p) => p.slot)).toEqual(["cover", "logo", "front", { photo: 0 }]);
    expect(plan[0].file.dataUrl).toBe("data:image/jpeg;base64,BBB");
    expect(plan[0].file.kind).toBe("image");
    expect(plan[2].file.kind).toBe("document");
    // With a cover photo, every gallery photo is uploaded.
    expect(planUploads({ ...d, cover: "data:image/jpeg;base64,COVER" }).filter((p) => typeof p.slot === "object" && "photo" in p.slot)).toHaveLength(2);
  });
  it("builds the POST /merchant/stores body like the app", () => {
    const d = draft({
      description: " tasty ",
      phone: "0555",
      addressLine1: "12 rue X",
      addressLine2: "2nd floor",
      wilayaName: "Alger",
      city: "Bab El Oued",
      latitude: 36.7,
      longitude: 3.05,
      nif: " 123 ",
      additionalDocs: [{ id: "d1", name: "Doc 1", dataUrl: "data:image/jpeg;base64,X" }],
    });
    const body = buildCreateBody(d, { cover: "https://c", front: "https://f", docs: ["https://d1"], photos: ["https://g1"] }, normalizeHours(d.hours));
    expect(body).toMatchObject({
      name: "Epicerie Yacine",
      description: "tasty",
      phone: "0555",
      email: null,
      image: "https://c",
      logo: null,
      gallery: ["https://g1"],
      location: "12 rue X, 2nd floor",
      city: "Bab El Oued",
      wilaya: "Alger",
      latitude: 36.7,
      longitude: 3.05,
      category_slugs: ["grocery"],
      documents: {
        commercial_register_front_url: "https://f",
        commercial_register_back_url: null,
        nif: "123",
        nis: "",
        additional_docs: [{ id: "d1", name: "Doc 1", url: "https://d1" }],
      },
    });
    expect(body.hours.fri.enabled).toBe(false);
    expect(body.hours.sat).toEqual({ enabled: true, shifts: [{ open: "08:00", close: "22:00" }] });
    // The server action accepts what the browser builds, and refuses a stray body.
    expect(CreateStoreSchema.safeParse(body).success).toBe(true);
    expect(CreateStoreSchema.safeParse({ ...body, name: "" }).success).toBe(false);
    expect(CreateStoreSchema.safeParse({ ...body, image: "javascript:alert(1)" }).success).toBe(false);
  });
});

describe("dashboard mapping", () => {
  const stores: GlobalStoreRow[] = [
    { id: "a", name: "A", revenue: 12.5, orders: 1200, rating: 4.25, bundle: 3, in_store_revenue: 5000 },
    { id: "b", name: "B", revenue: 40, orders: 80, rating: 4.9, bundle: 0, in_store_revenue: 0 },
  ];
  it("parses the period, defaulting to this week", () => {
    expect(parsePeriod("today")).toBe("today");
    expect(parsePeriod("custom")).toBe("this_week");
    expect(parsePeriod(undefined)).toBe("this_week");
  });
  it("orders the tabs like the app and drops the missing ones", () => {
    const tabs = [{ key: "bundles" }, { key: "orders" }, { key: "revenue" }] as { key: "bundles" | "orders" | "revenue" }[];
    expect(orderTabs(["revenue", "orders", "products", "bundles"], tabs).map((t) => t.key)).toEqual(["revenue", "orders", "bundles"]);
    expect(orderTabs(["revenue"], undefined)).toEqual([]);
  });
  it("maps the in-store figures (zero when absent)", () => {
    expect(toInStoreView({ revenue: 10, sales_count: 2, avg_ticket: 5 })).toEqual({ revenue: 10, salesCount: 2, avgTicket: 5 });
    expect(toInStoreView(undefined)).toEqual({ revenue: 0, salesCount: 0, avgTicket: 0 });
  });
  it("maps the store and global responses", () => {
    const store = toStoreDashboard("today", { tabs: [{ key: "orders" }, { key: "revenue" }] as never, in_store: { revenue: 1, sales_count: 1, avg_ticket: 1 } });
    expect(store.tabs.map((t) => t.key)).toEqual(["revenue", "orders"]);
    expect(store.inStore.salesCount).toBe(1);
    const global = toGlobalDashboard("this_year", { tabs: [{ key: "ratings" }, { key: "overview" }] as never, in_store: { revenue: 0, sales_count: 0, avg_ticket: 0 }, stores });
    expect(global.tabs.map((t) => t.key)).toEqual(["overview", "ratings"]);
    expect(global.stores).toHaveLength(2);
  });
  it("formats leaderboard metrics like the app", () => {
    expect(formatMetric("revenue", 12.5)).toBe("12.5K");
    expect(formatMetric("bundle", 0)).toBe("0K");
    expect(formatMetric("orders", 1200)).toBe("1,200");
    expect(formatMetric("rating", 4.25)).toBe("4.3★");
  });
  it("ranks stores by the tab's metric", () => {
    expect(leaderboard(stores, "revenue").map((r) => [r.rank, r.label, r.display])).toEqual([
      [1, "B", "40K"],
      [2, "A", "12.5K"],
    ]);
    expect(leaderboard(stores, "orders")[0].label).toBe("A");
    expect(comparisonRows(stores)[0]).toEqual(["A", "12.5K", "1,200", "4.3★", "3K"]);
  });
  it("sends each recommendation to a POS page", () => {
    expect(ctaHref("build_pack")).toBe("/packs");
    expect(ctaHref("set_hours")).toBe("/store?tab=hours");
    expect(ctaHref("whatever")).toBe("/strategy");
  });
});
