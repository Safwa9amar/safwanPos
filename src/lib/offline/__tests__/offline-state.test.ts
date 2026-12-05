import { describe, expect, it } from "vitest";

import { DEFAULT_LIMITS, MANY_WAITING, effectiveNowMs, nextClockSeen, offlineView, sanitizeLimits, splitDuration } from "@/lib/offline/offline-state";

const T0 = Date.parse("2026-12-10T08:00:00.000Z");
const H = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();
const view = (hoursSince: number, over: Partial<Parameters<typeof offlineView>[0]> = {}) =>
  offlineView({ lastSyncAt: iso(T0), clockSeenAt: null, now: new Date(T0 + hoursSince * H), limits: DEFAULT_LIMITS, pending: 0, online: false, ...over });

describe("offlineView phases", () => {
  it("is synced when online and fresh, offline when the last round could not reach Blink", () => {
    expect(view(0.01, { online: true }).phase).toBe("synced");
    expect(view(0.01, { online: false }).phase).toBe("offline");
    expect(view(11.99).phase).toBe("offline");
  });
  it("warns from 12 h", () => {
    expect(view(12).phase).toBe("warning");
    expect(view(12).hours).toBe(12);
    expect(view(59.99).phase).toBe("warning");
  });
  it("gives the last warning from 60 h, with the time left", () => {
    const v = view(60);
    expect(v.phase).toBe("last_warning");
    expect(v.blocksInMs).toBe(12 * H);
    expect(view(71.99).phase).toBe("last_warning");
  });
  it("blocks from 72 h", () => {
    const v = view(72);
    expect(v.phase).toBe("blocked");
    expect(v.blocksInMs).toBe(0);
    expect(view(500).phase).toBe("blocked");
  });
  it("an online till that has not completed a sync for 13 h is still in the warning phase", () => {
    expect(view(13, { online: true }).phase).toBe("warning");
  });
  it("uses the server limits", () => {
    const limits = { warn_h: 2, block_h: 20 };
    expect(view(1.9, { limits }).phase).toBe("offline");
    expect(view(2, { limits }).phase).toBe("warning");
    expect(view(8, { limits }).phase).toBe("last_warning");
    expect(view(20, { limits }).phase).toBe("blocked");
  });
  it("falls back to 12 / 72 for missing or inconsistent limits", () => {
    expect(sanitizeLimits(null)).toEqual(DEFAULT_LIMITS);
    expect(sanitizeLimits({ warn_h: 10, block_h: 5 })).toEqual(DEFAULT_LIMITS);
    expect(view(13, { limits: { warn_h: 0, block_h: 0 } }).phase).toBe("warning");
  });
  it("a till that never synced has no age and is never blocked", () => {
    expect(view(1000, { lastSyncAt: null }).phase).toBe("offline");
    expect(view(1000, { lastSyncAt: null, online: true }).phase).toBe("synced");
    expect(view(1000, { lastSyncAt: "garbage" }).blocksInMs).toBeNull();
  });
  it("when the block is closer than 12 h after the warning, the last warning starts at the warning", () => {
    const limits = { warn_h: 5, block_h: 10 };
    expect(view(4.9, { limits }).phase).toBe("offline");
    expect(view(5, { limits }).phase).toBe("last_warning");
    expect(view(5, { limits }).blocksInMs).toBe(5 * H);
  });
});

describe("the PC clock set back", () => {
  it("uses the larger of the clock and the last time seen", () => {
    // The till saw T0 + 30 h, then somebody set the PC date back to T0 + 1 h.
    const v = view(1, { clockSeenAt: iso(T0 + 30 * H) });
    expect(v.ageMs).toBe(30 * H);
    expect(v.phase).toBe("warning");
  });
  it("cannot reset a blocked till", () => {
    expect(view(0, { clockSeenAt: iso(T0 + 80 * H) }).phase).toBe("blocked");
  });
  it("cannot shorten the outage: the age keeps growing from the kept reading", () => {
    const seen = iso(T0 + 30 * H);
    const a = view(1, { clockSeenAt: seen });
    // Clock still behind the kept reading: age stays at the kept value, never goes down.
    const b = view(2, { clockSeenAt: seen });
    expect(b.ageMs).toBe(a.ageMs);
    // Once the clock passes the kept reading it grows again.
    expect(view(31, { clockSeenAt: seen }).ageMs).toBe(31 * H);
  });
  it("never produces a negative age when the clock is before the last sync", () => {
    expect(view(-5).ageMs).toBe(0);
  });
  it("effectiveNowMs ignores an unreadable reading", () => {
    expect(effectiveNowMs(new Date(T0), "nope")).toBe(T0);
    expect(effectiveNowMs(new Date(T0), null)).toBe(T0);
  });
  it("nextClockSeen only moves forward and returns null when nothing changes", () => {
    expect(nextClockSeen(null, new Date(T0 + 5 * H))).toBe(iso(T0 + 5 * H));
    expect(nextClockSeen(iso(T0 + 5 * H), new Date(T0 + 2 * H))).toBeNull();
    expect(nextClockSeen(iso(T0 + 5 * H), new Date(T0 + 6 * H))).toBe(iso(T0 + 6 * H));
    expect(nextClockSeen("nope", new Date(T0))).toBe(iso(T0));
  });
});

describe("many waiting", () => {
  it("flags 500 waiting operations whatever the age, and does not block", () => {
    expect(view(0.1, { pending: MANY_WAITING - 1 }).manyWaiting).toBe(false);
    const v = view(0.1, { pending: MANY_WAITING });
    expect(v.manyWaiting).toBe(true);
    expect(v.phase).toBe("offline");
  });
});

describe("splitDuration", () => {
  it("rounds up to whole minutes", () => {
    expect(splitDuration(11 * H + 20 * 60_000)).toEqual({ hours: 11, minutes: 20 });
    expect(splitDuration(59_000)).toEqual({ hours: 0, minutes: 1 });
    expect(splitDuration(-5)).toEqual({ hours: 0, minutes: 0 });
  });
});
