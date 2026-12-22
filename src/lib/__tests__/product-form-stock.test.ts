import { describe, expect, it } from "vitest";
import { formStockSchema } from "@/lib/product-edit";

describe("formStockSchema", () => {
  it("lets an edit save a product that is sold below zero (the sheet has no stock field; an edit never sends stock)", () => {
    expect(formStockSchema(true).safeParse(-8).success).toBe(true);
    expect(formStockSchema(true).safeParse("-92").success).toBe(true);
  });

  it("still refuses a negative opening stock on a new product", () => {
    const r = formStockSchema(false).safeParse(-1);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe("inventory.edit.err.stock");
    expect(formStockSchema(false).safeParse("5").success).toBe(true);
  });
});
