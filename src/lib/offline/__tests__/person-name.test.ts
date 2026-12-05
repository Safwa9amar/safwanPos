import { describe, expect, it } from "vitest";

import { canonicalPersonName } from "@/lib/offline/person-name";

describe("canonicalPersonName", () => {
  const known = [{ name: "Hamza S", putIn: 0, takenOut: 0 }];
  it("files a spelling under the one already used", () => {
    expect(canonicalPersonName(known, "  hamza   s ")).toBe("Hamza S");
  });
  it("keeps a new name, tidied", () => {
    expect(canonicalPersonName(known, "  Amine   B ")).toBe("Amine B");
  });
});
