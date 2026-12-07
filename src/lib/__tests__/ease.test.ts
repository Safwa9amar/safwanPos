import { describe, expect, it } from "vitest";
import { easeOutCubic, rollValue } from "../ease";

describe("easeOutCubic", () => {
  it("runs 0 to 1 and clamps", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(-5)).toBe(0);
    expect(easeOutCubic(9)).toBe(1);
  });
  it("starts fast and never goes backwards", () => {
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
    let last = 0;
    for (let i = 0; i <= 20; i++) {
      const v = easeOutCubic(i / 20);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
  });
});

describe("rollValue", () => {
  it("lands exactly on the target", () => {
    expect(rollValue(0.1, 12.34, 1)).toBe(12.34);
    expect(rollValue(0.1, 12.34, 2)).toBe(12.34);
    expect(rollValue(5, 5, 0.5)).toBe(5);
  });
  it("starts at the origin and stays between the two values", () => {
    expect(rollValue(10, 20, 0)).toBe(10);
    const mid = rollValue(10, 20, 0.4);
    expect(mid).toBeGreaterThan(10);
    expect(mid).toBeLessThan(20);
    const down = rollValue(20, 10, 0.4);
    expect(down).toBeLessThan(20);
    expect(down).toBeGreaterThan(10);
  });
});
