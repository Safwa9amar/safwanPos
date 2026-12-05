import { describe, expect, it } from "vitest";

import { hasOfflineLimitsErrors, validateOfflineLimits } from "@/lib/offline/offline-limits";

describe("validateOfflineLimits", () => {
  it("accepts the defaults and the extremes", () => {
    for (const [w, b] of [[12, 72], [1, 2], [167, 168], [48, 168], [2, 6]]) expect(validateOfflineLimits(w, b)).toEqual({});
  });
  it("refuses numbers that are not whole", () => {
    expect(validateOfflineLimits(1.5, 72).warn_h).toBe("settings.offline.error.not_whole");
    expect(validateOfflineLimits(12, 72.2).block_h).toBe("settings.offline.error.not_whole");
    expect(validateOfflineLimits(NaN, NaN)).toEqual({ warn_h: "settings.offline.error.not_whole", block_h: "settings.offline.error.not_whole" });
    expect(validateOfflineLimits("12", undefined).warn_h).toBe("settings.offline.error.not_whole");
  });
  it("needs a warning of at least 1 hour", () => {
    expect(validateOfflineLimits(0, 72).warn_h).toBe("settings.offline.error.warn_min");
    expect(validateOfflineLimits(-3, 72).warn_h).toBe("settings.offline.error.warn_min");
  });
  it("stops at 168 hours (7 days) at most", () => {
    expect(validateOfflineLimits(12, 169).block_h).toBe("settings.offline.error.block_max");
    expect(validateOfflineLimits(12, 1000).block_h).toBe("settings.offline.error.block_max");
  });
  it("stop must be later than the warning", () => {
    expect(validateOfflineLimits(12, 12).block_h).toBe("settings.offline.error.block_after_warn");
    expect(validateOfflineLimits(72, 12).block_h).toBe("settings.offline.error.block_after_warn");
    expect(validateOfflineLimits(168, 168).block_h).toBe("settings.offline.error.block_after_warn");
    expect(validateOfflineLimits(1, 1).block_h).toBe("settings.offline.error.block_after_warn");
  });
  it("uses the bounds the server sent", () => {
    expect(validateOfflineLimits(2, 200, { warn_min: 2, block_max: 240 })).toEqual({});
    expect(validateOfflineLimits(1, 200, { warn_min: 2, block_max: 240 }).warn_h).toBe("settings.offline.error.warn_min");
  });
  it("hasOfflineLimitsErrors", () => {
    expect(hasOfflineLimitsErrors({})).toBe(false);
    expect(hasOfflineLimitsErrors(validateOfflineLimits(0, 72))).toBe(true);
  });
});
