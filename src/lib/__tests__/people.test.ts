import { describe, expect, it } from "vitest";

import { canonicalPersonName, cleanPersonName, mergePersonTotals, personKey } from "../people";

describe("person names", () => {
  it("treats case and spacing as the same person", () => {
    expect(personKey("  hamza   S ")).toBe(personKey("Hamza s"));
    expect(cleanPersonName("  Hamza   S ")).toBe("Hamza S");
  });
});

describe("mergePersonTotals", () => {
  it("adds what each person put in and took out, keeping the first spelling", () => {
    const people = mergePersonTotals(
      [
        { personName: "Hamza", amount: 10 },
        { personName: "Ali", amount: 200 },
      ],
      [
        { personName: "hamza", amount: 50 },
        { personName: "Hamza ", amount: 0.1 },
        { personName: "Karim", amount: 30 },
      ]
    );
    expect(people).toEqual([
      { name: "Ali", putIn: 200, takenOut: 0 },
      { name: "Hamza", putIn: 10, takenOut: 50.1 },
      { name: "Karim", putIn: 0, takenOut: 30 },
    ]);
  });

  it("leaves out entries recorded before names were kept", () => {
    expect(mergePersonTotals([{ personName: null, amount: 5 }], [{ personName: "  ", amount: 5 }])).toEqual([]);
  });
});

describe("canonicalPersonName", () => {
  const known = [{ name: "Hamza S", putIn: 0, takenOut: 0 }];
  it("files a spelling under the one already used", () => {
    expect(canonicalPersonName(known, "  hamza   s ")).toBe("Hamza S");
  });
  it("keeps a new name, tidied", () => {
    expect(canonicalPersonName(known, "  Amine   B ")).toBe("Amine B");
  });
});
