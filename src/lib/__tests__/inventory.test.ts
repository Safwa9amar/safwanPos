import { describe, expect, it } from "vitest";
import { marginPct, movementLabelKey } from "@/lib/inventory";

describe("inventory helpers", () => {
  it("margin", () => {
    expect(marginPct(200, 150)).toBe(25);
    expect(marginPct(200, null)).toBeNull();
    expect(marginPct(0, 10)).toBeNull();
    expect(marginPct(100, 120)).toBe(-20);
  });
  it("labels", () => {
    expect(movementLabelKey("sale", null)).toBe("inventory.stock.reason.sale");
    expect(movementLabelKey("adjustment_out", "damaged")).toBe("inventory.stock.sub.damaged");
  });
});
