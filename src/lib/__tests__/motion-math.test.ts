import { describe, expect, it } from "vitest";

import { enterWindowOpen, increased, pillBox, staggerDelay, staggerTotal } from "@/lib/motion-math";

describe("staggerDelay", () => {
  it("is 0 for the first item and steps up", () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(1)).toBe(35);
    expect(staggerDelay(3)).toBe(105);
  });
  it("caps so a long list never waits", () => {
    expect(staggerDelay(8)).toBe(280);
    expect(staggerDelay(50)).toBe(280);
  });
  it("ignores bad input", () => {
    expect(staggerDelay(-2)).toBe(0);
    expect(staggerDelay(Number.NaN)).toBe(0);
  });
});

describe("staggerTotal", () => {
  it("stays inside the page entrance budget for a normal page", () => {
    expect(staggerTotal(4)).toBeLessThanOrEqual(450);
    expect(staggerTotal(30)).toBeLessThanOrEqual(520);
    expect(staggerTotal(0)).toBe(0);
  });
});

describe("increased", () => {
  it("is true only for a real increase", () => {
    expect(increased(2, 3)).toBe(true);
    expect(increased(3, 3)).toBe(false);
    expect(increased(3, 1)).toBe(false);
  });
  it("is false for the first value", () => {
    expect(increased(undefined, 5)).toBe(false);
    expect(increased(null, 5)).toBe(false);
  });
});

describe("pillBox", () => {
  it("is relative to the list and rounded", () => {
    expect(pillBox({ left: 110.126, top: 54, width: 80, height: 28 }, { left: 100, top: 50, width: 400, height: 40 })).toEqual({ left: 10.13, top: 4, width: 80, height: 28 });
  });
  it("works in RTL where the trigger sits at the list's right end", () => {
    const box = pillBox({ left: 420, top: 50, width: 80, height: 28 }, { left: 100, top: 50, width: 400, height: 28 });
    expect(box.left).toBe(320);
  });
});

describe("enterWindowOpen", () => {
  it("is open until rows have appeared", () => {
    expect(enterWindowOpen(null, 10_000)).toBe(true);
  });
  it("closes shortly after the first rows", () => {
    expect(enterWindowOpen(1000, 1300)).toBe(true);
    expect(enterWindowOpen(1000, 1800)).toBe(false);
  });
});
