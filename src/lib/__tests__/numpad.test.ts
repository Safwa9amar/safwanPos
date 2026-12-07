import { describe, expect, it } from "vitest";

import { allowsDecimals, applyKey, isMobileOs, isNumericField, shouldOpenPad, type PadFieldLike, type PadKey } from "@/lib/numpad";

const type = (keys: PadKey[], o: { fresh?: boolean; decimals?: boolean; maxLength?: number } = {}, start = "") => {
  let fresh = o.fresh ?? false;
  return keys.reduce((buf, k) => {
    const next = applyKey(buf, k, { fresh, decimals: o.decimals ?? true, maxLength: o.maxLength });
    fresh = false;
    return next;
  }, start);
};

describe("applyKey", () => {
  it("types digits and removes leading zeros", () => {
    expect(type(["1", "2", "3"])).toBe("123");
    expect(type(["0", "5"])).toBe("5");
    expect(type(["0", "0", "0"])).toBe("0");
    expect(type(["00"])).toBe("0");
    expect(type(["000"])).toBe("0");
    expect(type(["5", "000"])).toBe("5000");
    expect(type(["5", "00"])).toBe("500");
  });
  it("handles the decimal point", () => {
    expect(type(["."])).toBe("0.");
    expect(type(["1", ".", "5"])).toBe("1.5");
    expect(type(["1", ".", ".", "5"])).toBe("1.5");
    expect(type([".", "0", "5"])).toBe("0.05");
    expect(type([".", "0", "0"])).toBe("0.00");
  });
  it("ignores the point when decimals are off", () => {
    expect(type(["1", ".", "5"], { decimals: false })).toBe("15");
    expect(type(["."], { decimals: false })).toBe("");
  });
  it("backspace and clear act on the existing value, even when fresh", () => {
    expect(applyKey("123", "back", { fresh: true, decimals: true })).toBe("12");
    expect(applyKey("", "back", { fresh: false, decimals: true })).toBe("");
    expect(applyKey("123", "clear", { fresh: true, decimals: true })).toBe("");
  });
  it("the first digit replaces the prefilled value", () => {
    expect(applyKey("435", "5", { fresh: true, decimals: true })).toBe("5");
    expect(applyKey("435", "000", { fresh: true, decimals: true })).toBe("0");
    expect(applyKey("435", ".", { fresh: true, decimals: true })).toBe("0.");
    expect(applyKey("435", "5", { fresh: false, decimals: true })).toBe("4355");
  });
  it("stops at the maximum length (12 by default)", () => {
    expect(type(Array(15).fill("1") as PadKey[])).toBe("111111111111");
    expect(type(["1", "2", "3", "4"], { maxLength: 3 })).toBe("123");
    expect(type(["9", "000"], { maxLength: 3 })).toBe("9");
  });
});

describe("isMobileOs", () => {
  it("spots phones and tablets", () => {
    expect(isMobileOs("Mozilla/5.0 (Linux; Android 14; Pixel 8)", 5)).toBe(true);
    expect(isMobileOs("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", 5)).toBe(true);
    expect(isMobileOs("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)", 5)).toBe(true);
    expect(isMobileOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5, "MacIntel")).toBe(true);
  });
  it("leaves PCs alone, touch or not", () => {
    expect(isMobileOs("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130", 10, "Win32")).toBe(false);
    expect(isMobileOs("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0, "MacIntel")).toBe(false);
    expect(isMobileOs("Mozilla/5.0 (X11; Linux x86_64)", 0)).toBe(false);
  });
});

describe("shouldOpenPad", () => {
  const base = { mobileOs: false };
  it("never opens on a phone or tablet, whatever the mode", () => {
    for (const mode of ["auto", "always", "off"] as const) expect(shouldOpenPad({ mode, mobileOs: true, pointerType: "touch" })).toBe(false);
  });
  it("off never opens, always always opens", () => {
    expect(shouldOpenPad({ ...base, mode: "off", pointerType: "touch" })).toBe(false);
    expect(shouldOpenPad({ ...base, mode: "always", pointerType: "mouse" })).toBe(true);
    expect(shouldOpenPad({ ...base, mode: "always", pointerType: "keyboard" })).toBe(true);
  });
  it("auto opens for a finger or a pen, not a mouse or Tab", () => {
    expect(shouldOpenPad({ ...base, mode: "auto", pointerType: "touch" })).toBe(true);
    expect(shouldOpenPad({ ...base, mode: "auto", pointerType: "pen" })).toBe(true);
    expect(shouldOpenPad({ ...base, mode: "auto", pointerType: "mouse" })).toBe(false);
    expect(shouldOpenPad({ ...base, mode: "auto", pointerType: "keyboard" })).toBe(false);
    expect(shouldOpenPad({ ...base, mode: "auto", pointerType: null })).toBe(false);
  });
});

const field = (o: Partial<PadFieldLike> & { attrs?: Record<string, string> } = {}): PadFieldLike => ({
  tagName: "INPUT",
  type: "text",
  disabled: false,
  readOnly: false,
  ...o,
  getAttribute: (n) => o.attrs?.[n] ?? null,
});

describe("isNumericField", () => {
  it("accepts number inputs and decimal / numeric ones", () => {
    expect(isNumericField(field({ type: "number" }))).toBe(true);
    expect(isNumericField(field({ attrs: { inputmode: "decimal" } }))).toBe(true);
    expect(isNumericField(field({ attrs: { inputmode: "numeric" } }))).toBe(true);
    expect(isNumericField(field({ attrs: { inputmode: "none", "data-numpad-im": "decimal" } }))).toBe(true);
  });
  it("rejects everything else", () => {
    expect(isNumericField(field())).toBe(false);
    expect(isNumericField(field({ type: "tel", attrs: { inputmode: "tel" } }))).toBe(false);
    expect(isNumericField(field({ type: "password", attrs: { inputmode: "numeric" } }))).toBe(false);
    expect(isNumericField(field({ type: "number", disabled: true }))).toBe(false);
    expect(isNumericField(field({ type: "number", readOnly: true }))).toBe(false);
    expect(isNumericField(field({ type: "number", attrs: { "data-numpad": "off" } }))).toBe(false);
    expect(isNumericField(field({ tagName: "TEXTAREA", attrs: { inputmode: "numeric" } }))).toBe(false);
    expect(isNumericField(null)).toBe(false);
  });
  it("only inputmode=numeric drops the decimal point", () => {
    expect(allowsDecimals(field({ attrs: { inputmode: "numeric" } }))).toBe(false);
    expect(allowsDecimals(field({ attrs: { inputmode: "decimal" } }))).toBe(true);
    expect(allowsDecimals(field({ type: "number" }))).toBe(true);
  });
});
