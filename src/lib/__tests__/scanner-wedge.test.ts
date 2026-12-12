import { describe, expect, it } from "vitest";

import { WEDGE_IDLE, looksLikeScan, wedgeDigit, wedgeStep, type WedgeState } from "@/lib/scanner-wedge";

/** Feeds keys `gap` ms apart and returns the scans produced. */
function type(keys: string[], gap = 10, start = 1000) {
  let state: WedgeState = WEDGE_IDLE;
  const scans: string[] = [];
  keys.forEach((key, i) => {
    const r = wedgeStep(state, { key, code: /^[0-9]$/.test(key) ? `Digit${key}` : key, at: start + i * gap });
    state = r.state;
    if (r.scan) scans.push(r.scan);
  });
  return scans;
}

describe("scanner wedge", () => {
  it("reads a fast burst of digits closed by Enter as one scan", () => {
    expect(type([..."6130001000055", "Enter"])).toEqual(["6130001000055"]);
  });
  it("ignores a person typing digits slowly", () => {
    expect(type([..."613000", "Enter"], 250)).toEqual([]);
  });
  it("ignores bursts that are too short or too long", () => {
    expect(type([..."12345", "Enter"])).toEqual([]);
    expect(type([..."123456789012345", "Enter"])).toEqual([]);
  });
  it("drops the burst when another key comes in between", () => {
    expect(type([..."613", "a", ..."000100", "Enter"])).toEqual(["000100"]);
    expect(type([..."61300", "Shift", "Enter"])).toEqual([]);
  });
  it("reads two scans in a row", () => {
    expect(type([..."11111111", "Enter", ..."22222222", "Enter"])).toEqual(["11111111", "22222222"]);
  });
  it("reads digits from the key position when the layout types other characters (Arabic)", () => {
    expect(wedgeDigit("٥", "Digit5")).toBe("5");
    expect(wedgeDigit("&", "Digit1")).toBe("1");
    expect(wedgeDigit("3", "Numpad3")).toBe("3");
    expect(wedgeDigit("a", "KeyA")).toBeNull();
  });
});

describe("looksLikeScan", () => {
  it("is a fast word of 6+ characters", () => {
    expect(looksLikeScan("6111245000123", 10)).toBe(true);
    expect(looksLikeScan("6111245000123", 500)).toBe(false);
    expect(looksLikeScan("3 coca", 10)).toBe(false);
    expect(looksLikeScan("3*c", 10)).toBe(false);
  });
});
