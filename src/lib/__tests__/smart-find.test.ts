import { describe, expect, it } from "vitest";

import { smartFind, smartMatches, type Findable } from "@/lib/smart-find";

const P: (Findable & { id: string })[] = [
  { id: "ifri", name: "مياه معدنية إفري 1.5 ل", barcodes: ["6130001000055"], also: ["Ifri Eau Minérale 1.5L", "Ifri", "Drinks"] },
  { id: "coca1l", name: "Coca-Cola 1L", barcodes: ["6130001000017"], also: ["كوكا كولا 1 ل", "Coca-Cola Company", "Drinks"] },
  { id: "cocacan", name: "coca cola cannete 33cl", barcodes: ["124664"], also: ["Drinks"] },
  { id: "candia", name: "Lait Candia 1L", barcodes: ["6130003000015"], also: ["حليب كانديا 1 ل", "Candia Algérie", "Dairy"] },
  { id: "bimo", name: "Biscuits Bimo Choco", barcodes: ["6130004000014"], also: ["Snacks"] },
  { id: "creme", name: "A-Derma Exomega Control Crème Émolliente 400 ml", barcodes: ["3282770149531"], also: ["Cosmetics"] },
];
const ids = (text: string) => smartFind(P, text, (p) => p).map((p) => p.id);

describe("smart find", () => {
  it("finds the exact barcode first", () => {
    expect(ids("6130001000017")).toEqual(["coca1l"]);
    expect(ids("124664")[0]).toBe("cocacan");
  });
  it("finds by the start, the end or a part of a barcode", () => {
    expect(ids("0055")).toEqual(["ifri"]);
    expect(ids("61300030")).toEqual(["candia"]);
    expect(ids("12")).toEqual([]);
  });
  it("finds by a few letters of the name, whatever the case and the accents", () => {
    expect(ids("coca")).toEqual(["coca1l", "cocacan"]);
    expect(ids("creme emol")).toEqual(["creme"]);
    expect(ids("BIMO")).toEqual(["bimo"]);
  });
  it("finds a product by its name in another language, its brand or its category", () => {
    expect(ids("ifri")).toEqual(["ifri"]);
    expect(ids("حليب")).toEqual(["candia"]);
    expect(ids("كوكا")).toEqual(["coca1l"]);
    expect(ids("dairy")).toEqual(["candia"]);
  });
  it("folds Arabic letter variants (إ / ا, ة / ه)", () => {
    expect(ids("افري")).toEqual(["ifri"]);
    expect(ids("معدنيه")).toEqual(["ifri"]);
  });
  it("accepts the words in any order and needs all of them", () => {
    expect(ids("1l coca")).toEqual(["coca1l"]);
    expect(ids("coca lait")).toEqual([]);
  });
  it("forgives one wrong letter in a longer word", () => {
    expect(ids("candai")).toEqual([]);
    expect(ids("cendia")).toEqual(["candia"]);
    expect(ids("biscuit bino")).toEqual(["bimo"]);
  });
  it("ranks a name match above a match elsewhere, and limits the list", () => {
    expect(ids("drinks").length).toBe(3);
    expect(smartFind(P, "drinks", (p) => p, 2)).toHaveLength(2);
    expect(ids("")).toEqual([]);
  });
  it("filters a grid: empty text keeps everything", () => {
    expect(smartMatches("", P[0])).toBe(true);
    expect(smartMatches("pepsi", P[0])).toBe(false);
    expect(smartMatches("ifri", P[0])).toBe(true);
  });
});
