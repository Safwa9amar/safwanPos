import { describe, expect, it } from "vitest";

import type { ApiStoreDriver } from "@/lib/blink/types/riders";
import { driverBadge, driverMatches, formatDzPhone, groupDrivers, isFullLocalPhone, isOnTeam, localPhoneDigits, toIntlPhone } from "@/lib/riders";

const d = (over: Partial<ApiStoreDriver>): ApiStoreDriver => ({
  id: "d",
  store_id: "s",
  kind: "blink",
  rider_user_id: "u",
  full_name: "Reda Mebarki",
  phone: "+213555443322",
  vehicle_type: null,
  plate_number: null,
  notes: null,
  status: "active",
  avatar: null,
  deliveries: 0,
  on_delivery: false,
  created_at: "2026-01-01T00:00:00Z",
  ...over,
});

describe("phone normalization", () => {
  it("any spelling gives the same 9 local digits", () => {
    for (const p of ["0555 44 33 22", "+213 555 44 33 22", "213555443322", "00213555443322", "555443322"]) {
      expect(localPhoneDigits(p)).toBe("555443322");
    }
  });
  it("needs a full 9-digit number", () => {
    expect(isFullLocalPhone("0555 44 33 22")).toBe(true);
    expect(isFullLocalPhone("0555 44")).toBe(false);
    expect(isFullLocalPhone("")).toBe(false);
  });
  it("builds the API and display forms", () => {
    expect(toIntlPhone("0555 44 33 22")).toBe("+213555443322");
    expect(formatDzPhone("0555443322")).toBe("+213 555 44 33 22");
    expect(formatDzPhone("12345")).toBe("12345");
    expect(formatDzPhone(null)).toBe("");
  });
});

describe("driver badge + groups", () => {
  it("badge follows the app: invited, on delivery, active, else offline", () => {
    expect(driverBadge({ status: "invited", on_delivery: false })).toBe("invited");
    expect(driverBadge({ status: "active", on_delivery: true })).toBe("on_delivery");
    expect(driverBadge({ status: "active", on_delivery: false })).toBe("active");
    expect(driverBadge({ status: "inactive", on_delivery: true })).toBe("offline");
  });
  it("splits Blink riders, pending invitations and in-house drivers", () => {
    const g = groupDrivers([
      d({ id: "a" }),
      d({ id: "b", status: "invited" }),
      d({ id: "c", kind: "external", rider_user_id: null }),
      d({ id: "e", status: "inactive" }),
      d({ id: "x", status: "declined" }),
    ]);
    expect(g.blink.map((x) => x.id)).toEqual(["a", "e"]);
    expect(g.invited.map((x) => x.id)).toEqual(["b"]);
    expect(g.external.map((x) => x.id)).toEqual(["c"]);
    expect(g.activeCount).toBe(2);
  });
  it("searches name or phone digits", () => {
    expect(driverMatches(d({}), "reda")).toBe(true);
    expect(driverMatches(d({}), "0555 44")).toBe(true);
    expect(driverMatches(d({}), "0666")).toBe(false);
    expect(driverMatches(d({}), "  ")).toBe(true);
  });
  it("spots a rider already on the team", () => {
    expect(isOnTeam([d({ rider_user_id: "u1" })], { id: "u1" })).toBe(true);
    expect(isOnTeam([d({ rider_user_id: "u1", status: "declined" })], { id: "u1" })).toBe(false);
    expect(isOnTeam([d({ rider_user_id: "u2" })], { id: "u1" })).toBe(false);
  });
});
