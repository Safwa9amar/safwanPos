import { describe, expect, it } from "vitest";

import { OfflineBlockedError, assertNotBlocked, isOfflineBlocked } from "@/lib/offline/offline-blocked";
import { DEFAULT_LIMITS, offlineView } from "@/lib/offline/offline-state";

const T0 = Date.parse("2026-12-10T08:00:00.000Z");
const H = 3_600_000;
const at = (h: number) => offlineView({ lastSyncAt: new Date(T0).toISOString(), clockSeenAt: null, now: new Date(T0 + h * H), limits: DEFAULT_LIMITS, pending: 0, online: false });

describe("assertNotBlocked", () => {
  it("lets work through before 72 h, including the warning bands", () => {
    for (const h of [0, 13, 61, 71.9]) expect(() => assertNotBlocked(at(h))).not.toThrow();
  });
  it("throws OfflineBlockedError from 72 h, carrying the hours and the limit", () => {
    try {
      assertNotBlocked(at(80));
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(OfflineBlockedError);
      expect((e as OfflineBlockedError).code).toBe("offline_blocked");
      expect((e as OfflineBlockedError).message).toBe("offline_blocked");
      expect((e as OfflineBlockedError).hours).toBe(80);
      expect((e as OfflineBlockedError).limitH).toBe(72);
    }
  });
  it("never blocks a till that never synced", () => {
    const v = offlineView({ lastSyncAt: null, clockSeenAt: null, now: new Date(T0), limits: DEFAULT_LIMITS, pending: 0, online: false });
    expect(() => assertNotBlocked(v)).not.toThrow();
  });
  it("isOfflineBlocked recognises the error by class or message", () => {
    expect(isOfflineBlocked(new OfflineBlockedError(72, 72))).toBe(true);
    expect(isOfflineBlocked(new Error("offline_blocked"))).toBe(true);
    expect(isOfflineBlocked(new Error("other"))).toBe(false);
    expect(isOfflineBlocked("offline_blocked")).toBe(false);
  });
});
