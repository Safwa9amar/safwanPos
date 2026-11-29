import { describe, expect, it } from "vitest";

import type { ApiAssignableRider, ApiOrderRiders } from "@/lib/blink/types/orders";
import {
  blinkCandidates,
  canMarkDelivered,
  canMarkPickedUp,
  canRequestRider,
  deliveryPhase,
  formatCountdown,
  hasPendingRequest,
  isAsked,
  refetchDelay,
  riderRequestErrorKey,
  riderRequestNotice,
  sortOwnRiders,
} from "@/lib/order-delivery";
import type { OrderView } from "@/lib/orders";

const NOW = Date.parse("2026-11-29T10:00:00Z");
const later = (s: number) => new Date(NOW + s * 1000).toISOString();

type F = Pick<OrderView, "status" | "merchantStatus" | "riderAssignedAt" | "offer">;
const base: F = { status: "searching", merchantStatus: "ready", riderAssignedAt: null, offer: null };
const offer = (over: Partial<NonNullable<OrderView["offer"]>> = {}): NonNullable<OrderView["offer"]> => ({
  status: "pending",
  riderId: "r1",
  driverId: null,
  riderName: "Sam",
  mode: "blink",
  expiresAt: later(60),
  ...over,
});

describe("hasPendingRequest", () => {
  it("is pending until the deadline passes on this clock", () => {
    expect(hasPendingRequest({ ...base, offer: offer() }, NOW)).toBe(true);
    expect(hasPendingRequest({ ...base, offer: offer({ expiresAt: later(-1) }) }, NOW)).toBe(false);
  });
  it("is not pending once a rider holds the order or the server says declined", () => {
    expect(hasPendingRequest({ ...base, riderAssignedAt: later(-5), offer: offer() }, NOW)).toBe(false);
    expect(hasPendingRequest({ ...base, offer: offer({ status: "declined" }) }, NOW)).toBe(false);
    expect(hasPendingRequest({ ...base, status: "processing", offer: offer() }, NOW)).toBe(false);
  });
});

describe("deliveryPhase", () => {
  it("walks assign -> awaiting_rider -> tracking -> closed", () => {
    expect(deliveryPhase(base, NOW)).toBe("assign");
    expect(deliveryPhase({ ...base, offer: offer() }, NOW)).toBe("awaiting_rider");
    expect(deliveryPhase({ ...base, status: "heading_to_store", riderAssignedAt: later(-5) }, NOW)).toBe("tracking");
    expect(deliveryPhase({ ...base, status: "delivered" }, NOW)).toBe("closed");
    expect(deliveryPhase({ ...base, status: "canceled" }, NOW)).toBe("closed");
  });
  it("has nothing to do before the order is packed, unless a pool rider already took it", () => {
    expect(deliveryPhase({ ...base, merchantStatus: "accepted" }, NOW)).toBe("none");
    expect(deliveryPhase({ ...base, merchantStatus: "pending" }, NOW)).toBe("none");
    expect(deliveryPhase({ ...base, merchantStatus: "accepted", status: "heading_to_store" }, NOW)).toBe("tracking");
  });
  it("an expired pending request sends the merchant back to assign", () => {
    expect(deliveryPhase({ ...base, offer: offer({ expiresAt: later(-3) }) }, NOW)).toBe("assign");
  });
});

describe("riderRequestNotice", () => {
  it("says why the order is back to assign", () => {
    expect(riderRequestNotice({ ...base, offer: offer({ status: "declined" }) }, NOW)).toEqual({ kind: "declined", name: "Sam" });
    expect(riderRequestNotice({ ...base, offer: offer({ status: "expired" }) }, NOW)).toEqual({ kind: "expired", name: "Sam" });
    // pending on the server but past the deadline here counts as expired
    expect(riderRequestNotice({ ...base, offer: offer({ expiresAt: later(-1) }) }, NOW)).toEqual({ kind: "expired", name: "Sam" });
  });
  it("is silent while waiting or with no request", () => {
    expect(riderRequestNotice({ ...base, offer: offer() }, NOW)).toBeNull();
    expect(riderRequestNotice(base, NOW)).toBeNull();
  });
});

describe("own-driver hand-over", () => {
  it("only a driver without the app is marked by the merchant", () => {
    const own = { deliveryMode: "own" as const, riderId: null };
    expect(canMarkPickedUp({ ...own, status: "heading_to_store" })).toBe(true);
    expect(canMarkPickedUp({ ...own, status: "on_the_way" })).toBe(false);
    expect(canMarkDelivered({ ...own, status: "on_the_way" })).toBe(true);
    // an app driver / Blink rider reports every step themselves
    expect(canMarkPickedUp({ deliveryMode: "own", riderId: "r1", status: "heading_to_store" })).toBe(false);
    expect(canMarkDelivered({ deliveryMode: "blink", riderId: "r1", status: "on_the_way" })).toBe(false);
  });
});

describe("riderRequestErrorKey", () => {
  it("maps the server's English refusals to copy keys", () => {
    expect(riderRequestErrorKey(400, "This rider is busy right now")).toBe("busy");
    expect(riderRequestErrorKey(400, "This rider is offline in the Blink app")).toBe("offline");
    expect(riderRequestErrorKey(409, "Order changed, refresh and try again")).toBe("changed");
    expect(riderRequestErrorKey(409, "Already waiting for this rider to answer")).toBe("already_waiting");
  });
  it("needs status and text to agree", () => {
    expect(riderRequestErrorKey(500, "This rider is busy")).toBeNull();
    expect(riderRequestErrorKey(400, "Something else")).toBeNull();
    expect(riderRequestErrorKey(400, undefined)).toBeNull();
  });
});

describe("countdown + polling", () => {
  it("formats m:ss rounding up", () => {
    expect(formatCountdown(102_000)).toBe("1:42");
    expect(formatCountdown(500)).toBe("0:01");
    expect(formatCountdown(-5)).toBe("0:00");
  });
  it("refetches just after the deadline when it comes before the regular poll", () => {
    expect(refetchDelay(null, NOW, 10_000)).toBe(10_000);
    expect(refetchDelay(NOW + 3_000, NOW, 10_000)).toBe(3_500);
    expect(refetchDelay(NOW + 60_000, NOW, 10_000)).toBe(10_000);
    expect(refetchDelay(NOW - 5_000, NOW, 10_000)).toBe(1_000);
  });
});

const rider = (over: Partial<ApiAssignableRider>): ApiAssignableRider => ({
  id: "x",
  kind: "blink",
  name: "R",
  phone: null,
  avatar: null,
  vehicle_type: null,
  plate: null,
  deliveries: 0,
  distance_km: null,
  eta_min: null,
  status: "available",
  requested: false,
  declined: false,
  ...over,
});

describe("rider lists", () => {
  it("a rider already asked (live request) can't be asked again", () => {
    const o: F = { ...base, offer: offer({ riderId: "r1" }) };
    const r = rider({ id: "r1" });
    expect(isAsked(r, o, NOW)).toBe(true);
    expect(canRequestRider(r, true)).toBe(false);
    expect(isAsked(rider({ id: "r2" }), o, NOW)).toBe(false);
    // no live request: asked flag is moot
    expect(isAsked(r, { ...base, offer: offer({ status: "declined" }) }, NOW)).toBe(false);
  });
  it("only available riders can be requested", () => {
    expect(canRequestRider(rider({ status: "busy" }), false)).toBe(false);
    expect(canRequestRider(rider({ status: "offline" }), false)).toBe(false);
    expect(canRequestRider(rider({ status: "available" }), false)).toBe(true);
  });
  it("own riders: available first, then nearest", () => {
    const list = [
      rider({ id: "busy", status: "busy", distance_km: 0.1 }),
      rider({ id: "far", distance_km: 5 }),
      rider({ id: "near", distance_km: 1 }),
      rider({ id: "unknown" }),
    ];
    expect(sortOwnRiders(list).map((r) => r.id)).toEqual(["near", "far", "unknown", "busy"]);
  });
  it("blink candidates: the suggestion apart, the other available ones after", () => {
    const s = rider({ id: "s" });
    const res: ApiOrderRiders = {
      own: [],
      suggested: s,
      blink: [s, rider({ id: "a" }), rider({ id: "b", status: "busy" })],
    };
    const c = blinkCandidates(res);
    expect(c.suggested?.id).toBe("s");
    expect(c.others.map((r) => r.id)).toEqual(["a"]);
  });
});
