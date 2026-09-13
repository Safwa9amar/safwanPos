import { describe, expect, it } from "vitest";

import { shortId } from "../short-id";

/*
 * Real cuids taken from six sales seeded in the same run. Their first eight
 * characters are identical because a cuid begins with a timestamp — which is
 * why receipts used to print the same reference for a whole day's trading.
 */
const SALE_IDS = [
  "cmtztkweg002alzsdxtzv5scl",
  "cmtztkwei002elzsdkz1wwzow",
  "cmtztkwek002ilzsd5mczimzj",
  "cmtztkwem002mlzsd76fdygvk",
  "cmtztkweo002qlzsdwhznnxgj",
  "cmtztkweq002ulzsdg5wy97aj",
];

describe("shortId", () => {
  it("distinguishes records created in the same moment", () => {
    const leading = new Set(SALE_IDS.map((id) => id.slice(0, 8)));
    const short = new Set(SALE_IDS.map((id) => shortId(id)));

    // The old approach collapsed all six to one reference.
    expect(leading.size).toBe(1);
    expect(short.size).toBe(SALE_IDS.length);
  });

  it("returns the requested number of characters", () => {
    expect(shortId(SALE_IDS[0])).toHaveLength(8);
    expect(shortId(SALE_IDS[0], 4)).toHaveLength(4);
  });

  it("takes the random tail, not the timestamp prefix", () => {
    expect(shortId("cmtztkweg002alzsdxtzv5scl")).toBe("xtzv5scl");
  });

  it("returns an empty string when there is no id to show", () => {
    expect(shortId(null)).toBe("");
    expect(shortId(undefined)).toBe("");
    expect(shortId("")).toBe("");
  });

  it("does not pad an id shorter than the requested length", () => {
    expect(shortId("abc")).toBe("abc");
  });
});
