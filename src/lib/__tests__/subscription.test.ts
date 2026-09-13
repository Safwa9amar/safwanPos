import { describe, expect, it } from "vitest";

import { isSubscriptionActive } from "../subscription";

const DAY = 24 * 60 * 60 * 1000;
const yesterday = () => new Date(Date.now() - DAY);
const tomorrow = () => new Date(Date.now() + DAY);

describe("isSubscriptionActive", () => {
  it("allows a paid subscription", () => {
    expect(isSubscriptionActive("ACTIVE", null)).toBe(true);
    expect(isSubscriptionActive("ACTIVE", yesterday())).toBe(true);
  });

  it("allows a trial that has not run out", () => {
    expect(isSubscriptionActive("TRIAL", tomorrow())).toBe(true);
  });

  it("blocks a trial that has run out", () => {
    expect(isSubscriptionActive("TRIAL", yesterday())).toBe(false);
  });

  it("blocks an ended subscription regardless of any trial date", () => {
    expect(isSubscriptionActive("INACTIVE", tomorrow())).toBe(false);
    expect(isSubscriptionActive("CANCELED", tomorrow())).toBe(false);
    expect(isSubscriptionActive("INACTIVE", null)).toBe(false);
  });

  it("allows a trial with no end date, which is a brand-new account", () => {
    // This is also the shape every staff row has, and it is precisely why the
    // subscription must be resolved from the shop owner rather than from the
    // person signing in. Read on its own, a staff row always looks valid — so
    // a locked-out owner could sign in as their own cashier and carry on.
    expect(isSubscriptionActive("TRIAL", null)).toBe(true);
  });
});
