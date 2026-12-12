import { describe, expect, it } from "vitest";
import { amountInWords, arabicNumber, frenchNumber } from "@/lib/invoice/amount-in-words";

describe("frenchNumber", () => {
  it.each([
    [0, "zéro"], [1, "un"], [16, "seize"], [17, "dix-sept"], [21, "vingt et un"], [22, "vingt-deux"], [31, "trente et un"],
    [61, "soixante et un"], [70, "soixante-dix"], [71, "soixante et onze"], [72, "soixante-douze"], [79, "soixante-dix-neuf"],
    [80, "quatre-vingts"], [81, "quatre-vingt-un"], [90, "quatre-vingt-dix"], [91, "quatre-vingt-onze"], [99, "quatre-vingt-dix-neuf"],
    [100, "cent"], [101, "cent un"], [180, "cent quatre-vingts"], [200, "deux cents"], [201, "deux cent un"], [999, "neuf cent quatre-vingt-dix-neuf"],
    [1000, "mille"], [1001, "mille un"], [2000, "deux mille"], [80_000, "quatre-vingt mille"], [200_000, "deux cent mille"],
    [1234, "mille deux cent trente-quatre"], [1_000_000, "un million"], [2_000_000, "deux millions"], [200_000_000, "deux cents millions"],
    [80_000_000, "quatre-vingts millions"], [1_200_300, "un million deux cent mille trois cents"],
    [999_999_999, "neuf cent quatre-vingt-dix-neuf millions neuf cent quatre-vingt-dix-neuf mille neuf cent quatre-vingt-dix-neuf"],
  ])("%i", (n, words) => expect(frenchNumber(n)).toBe(words));
});

describe("amountInWords fr", () => {
  it("writes dinars and centimes", () => {
    expect(amountInWords(1234.5, "fr")).toBe("Mille deux cent trente-quatre dinars et cinquante centimes");
  });
  it("singular for 0 and 1", () => {
    expect(amountInWords(1, "fr")).toBe("Un dinar");
    expect(amountInWords(0, "fr")).toBe("Zéro dinar");
    expect(amountInWords(1.01, "fr")).toBe("Un dinar et un centime");
    expect(amountInWords(0.5, "fr")).toBe("Cinquante centimes");
  });
  it("de before dinars after a round number of millions", () => {
    expect(amountInWords(1_000_000, "fr")).toBe("Un million de dinars");
    expect(amountInWords(2_000_000, "fr-DZ")).toBe("Deux millions de dinars");
    expect(amountInWords(1_000_500, "fr")).toBe("Un million cinq cents dinars");
  });
  it("rounds to the centime and rejects the unwritable", () => {
    expect(amountInWords(0.999, "fr")).toBe("Un dinar");
    expect(amountInWords(-1, "fr")).toBe("");
    expect(amountInWords(NaN, "fr")).toBe("");
    expect(amountInWords(1_000_000_000, "fr")).toBe("");
  });
});

describe("amountInWords en", () => {
  it("works", () => {
    expect(amountInWords(1234.5, "en")).toBe("One thousand two hundred thirty-four dinars and fifty centimes");
    expect(amountInWords(1, "en")).toBe("One dinar");
  });
});

describe("arabic", () => {
  it.each([
    [1, "واحد"], [2, "اثنان"], [11, "أحد عشر"], [21, "واحد وعشرون"], [100, "مائة"], [200, "مائتان"], [125, "مائة وخمسة وعشرون"],
    [1000, "ألف"], [2000, "ألفان"], [3000, "ثلاثة آلاف"], [11_000, "أحد عشر ألفًا"], [100_000, "مائة ألف"], [200_000, "مائتا ألف"],
    [102_000, "مائة ألف وألفان"], [125_000, "مائة وخمسة وعشرون ألفًا"], [1_000_000, "مليون"], [2_000_000, "مليونان"], [5_000_000, "خمسة ملايين"],
    [1234, "ألف ومائتان وأربعة وثلاثون"],
  ])("%i", (n, words) => expect(arabicNumber(n)).toBe(words));

  it("counted nouns", () => {
    expect(amountInWords(1, "ar")).toBe("دينار واحد");
    expect(amountInWords(2, "ar")).toBe("ديناران");
    expect(amountInWords(5, "ar")).toBe("خمسة دنانير");
    expect(amountInWords(15, "ar")).toBe("خمسة عشر دينارًا");
    expect(amountInWords(200, "ar")).toBe("مائتا دينار");
    expect(amountInWords(1200, "ar")).toBe("ألف ومائتا دينار");
    expect(amountInWords(1234.5, "ar")).toBe("ألف ومائتان وأربعة وثلاثون دينارًا وخمسون سنتيمًا");
    expect(amountInWords(0.01, "ar")).toBe("سنتيم واحد");
    expect(amountInWords(0, "ar")).toBe("صفر دينار");
    expect(amountInWords(3.03, "ar")).toBe("ثلاثة دنانير وثلاثة سنتيمات");
  });
  it("reaches 999 999 999.99", () => {
    expect(amountInWords(999_999_999.99, "ar")).toContain("تسعمائة وتسعة وتسعون مليونًا");
  });
});
