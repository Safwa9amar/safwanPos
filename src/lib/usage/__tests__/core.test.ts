import { describe, expect, it } from "vitest";

import { addCount, capBuffer, isTrackablePage, localDay, pagePattern, parseBuffer, subtractSent, toEvents } from "../core";
import { USAGE_FEATURES } from "../features";

describe("pagePattern", () => {
  it("strips query and hash and replaces ids", () => {
    expect(pagePattern("/suppliers/3f2504e0-4f89-11d3-9a0c-0305e82c3301?tab=1")).toBe("/suppliers/[id]");
    expect(pagePattern("/repairs/123/print")).toBe("/repairs/[id]/print");
    expect(pagePattern("/invoices/AbC123xyz789QwErTy45")).toBe("/invoices/[id]");
    expect(pagePattern("/pos#cart")).toBe("/pos");
    expect(pagePattern("/")).toBe("/");
    expect(pagePattern("/Reports/Sales")).toBe("/reports/sales");
  });
  it("skips the sign-in flow and the lock screen", () => {
    expect(isTrackablePage("/lock")).toBe(false);
    expect(isTrackablePage("/login")).toBe(false);
    expect(isTrackablePage("/scan/[id]")).toBe(false);
    expect(isTrackablePage("/pos")).toBe(true);
    expect(isTrackablePage("/locks")).toBe(true);
  });
});

describe("buffer", () => {
  const now = new Date(2026, 11, 18, 10);
  it("adds counts per day, kind and key", () => {
    let b = addCount({}, "feature", "sale.cash", now);
    b = addCount(b, "feature", "sale.cash", now);
    b = addCount(b, "page", "/pos", now);
    expect(b["2026-12-18|feature|sale.cash"]).toBe(2);
    expect(toEvents(b)).toHaveLength(2);
  });
  it("ignores keys that are not fixed identifiers", () => {
    expect(addCount({}, "feature", "Sale Cash!", now)).toEqual({});
    expect(addCount({}, "feature", "a".repeat(81), now)).toEqual({});
  });
  it("caps at 400 entries dropping the oldest days first", () => {
    const b: Record<string, number> = {};
    for (let i = 0; i < 300; i++) b[`2026-12-17|feature|k${i}`] = 1;
    for (let i = 0; i < 300; i++) b[`2026-12-18|feature|k${i}`] = 1;
    const c = capBuffer(b, now);
    expect(Object.keys(c)).toHaveLength(400);
    expect(Object.keys(c).filter((k) => k.startsWith("2026-12-18"))).toHaveLength(300);
  });
  it("drops days the server would refuse", () => {
    expect(capBuffer({ "2026-11-01|page|/pos": 3, "2026-12-18|page|/pos": 1 }, now)).toEqual({ "2026-12-18|page|/pos": 1 });
  });
  it("keeps what was added while a send was in flight", () => {
    const b = { "2026-12-18|feature|sale.cash": 5 };
    expect(subtractSent(b, [{ day: "2026-12-18", kind: "feature", key: "sale.cash", count: 3 }])).toEqual({ "2026-12-18|feature|sale.cash": 2 });
    expect(subtractSent(b, [{ day: "2026-12-18", kind: "feature", key: "sale.cash", count: 5 }])).toEqual({});
  });
  it("parses a stored buffer defensively", () => {
    expect(parseBuffer("not json")).toEqual({});
    expect(parseBuffer(JSON.stringify({ "2026-12-18|page|/pos": 2, bad: 1, "2026-12-18|page|/x": -1 }))).toEqual({ "2026-12-18|page|/pos": 2 });
  });
  it("formats the local day", () => {
    expect(localDay(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});

describe("feature keys", () => {
  it("are all valid identifiers with a label", () => {
    for (const [k, label] of Object.entries(USAGE_FEATURES)) {
      expect(k).toMatch(/^[a-z0-9/_\-.:[\]]{1,80}$/);
      expect(label.length).toBeGreaterThan(2);
    }
  });
});
