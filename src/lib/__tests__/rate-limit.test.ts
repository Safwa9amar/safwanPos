import { beforeEach, describe, expect, it } from "vitest";

import {
  __resetRateLimits,
  clearRateLimit,
  peekRateLimit,
  recordFailure,
} from "../rate-limit";

const OPTIONS = { limit: 3, windowMs: 60_000 };

beforeEach(() => {
  __resetRateLimits();
});

describe("login throttling", () => {
  it("does not spend the allowance on a successful sign-in", () => {
    // The regression this exists for: the limiter counted every attempt, so a
    // shop whose terminals share one address behind NAT burned its allowance
    // on ordinary morning sign-ins and locked itself out of its own till.
    for (let i = 0; i < 50; i++) {
      expect(peekRateLimit("ip:shop", OPTIONS).ok).toBe(true);
    }
  });

  it("blocks once the failures reach the limit", () => {
    for (let i = 0; i < OPTIONS.limit; i++) {
      expect(peekRateLimit("email:victim", OPTIONS).ok).toBe(true);
      recordFailure("email:victim", OPTIONS);
    }
    const blocked = peekRateLimit("email:victim", OPTIONS);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("forgives earlier fumbles once the password is right", () => {
    recordFailure("email:amina", OPTIONS);
    recordFailure("email:amina", OPTIONS);
    expect(peekRateLimit("email:amina", OPTIONS).remaining).toBe(1);

    clearRateLimit("email:amina");

    expect(peekRateLimit("email:amina", OPTIONS).remaining).toBe(OPTIONS.limit);
  });

  it("keeps accounts independent, so one attacked account cannot lock out another", () => {
    for (let i = 0; i < OPTIONS.limit; i++) recordFailure("email:victim", OPTIONS);

    expect(peekRateLimit("email:victim", OPTIONS).ok).toBe(false);
    expect(peekRateLimit("email:someone-else", OPTIONS).ok).toBe(true);
  });

  it("reports how long the caller must wait", () => {
    for (let i = 0; i < OPTIONS.limit; i++) recordFailure("email:victim", OPTIONS);
    const { retryAfterSeconds } = peekRateLimit("email:victim", OPTIONS);
    expect(retryAfterSeconds).toBeGreaterThan(0);
    expect(retryAfterSeconds).toBeLessThanOrEqual(OPTIONS.windowMs / 1000);
  });
});
