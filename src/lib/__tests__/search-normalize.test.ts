import { describe, expect, it } from "vitest";

import { normalizeSearch } from "@/lib/search-normalize";

// SHARED CASES: verbatim from blink-server/src/lib/search-normalize.test.ts.
const NORMALIZE_CASES: Array<[string, string]> = [
  ["", ""],
  ["   ", ""],
  ["Café", "cafe"],
  ["CRÈME BRÛLÉE", "creme brulee"],
  ["Façade Œuvre", "facade œuvre"],
  ["  Hello   World  ", "hello world"],
  ["a\t\nb", "a b"],
  ["Ñandú", "nandu"],
  ["أحمد", "احمد"],
  ["إبراهيم", "ابراهيم"],
  ["آمنة", "امنه"],
  ["ٱلله", "الله"],
  ["مدرسة", "مدرسه"],
  ["مصطفى", "مصطفي"],
  ["مؤمن", "مومن"],
  ["شيئ", "شيي"],
  ["مُحَمَّد", "محمد"],
  ["كتـــاب", "كتاب"],
  ["٠٥٥٥١٢٣٤٥٦", "0555123456"],
  ["۰۵۵۵۱۲۳۴۵۶", "0555123456"],
  ["٠٧٧ ١٢٣", "077 123"],
  ["Prix: ٢٥٠ DA", "prix: 250 da"],
  ["+213 555 12 34 56", "+213 555 12 34 56"],
  ["#A1B2C3", "#a1b2c3"],
];

describe("normalizeSearch", () => {
  for (const [input, expected] of NORMALIZE_CASES) {
    it(`${JSON.stringify(input)} -> ${JSON.stringify(expected)}`, () => {
      expect(normalizeSearch(input)).toBe(expected);
    });
  }
  it("is idempotent", () => {
    for (const [, expected] of NORMALIZE_CASES) expect(normalizeSearch(expected)).toBe(expected);
  });
  it("handles null/undefined/empty", () => {
    expect(normalizeSearch(null)).toBe("");
    expect(normalizeSearch(undefined)).toBe("");
  });
});
