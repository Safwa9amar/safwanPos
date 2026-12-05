import { describe, expect, it } from "vitest";

import { CustomerSchema, PaymentSchema, WriteOffSchema } from "@/lib/offline/money-schemas";
import { blank, isOwnerLike, isOwnerOrManager } from "@/lib/offline/write-ctx";

describe("roles", () => {
  it("owner-like roles may forgive debt and use finance; only owner and manager delete expenses", () => {
    for (const r of ["owner", "manager", "repair"]) expect(isOwnerLike(r)).toBe(true);
    expect(isOwnerLike("cashier")).toBe(false);
    expect(isOwnerLike(null)).toBe(false);
    expect(isOwnerOrManager("manager")).toBe(true);
    expect(isOwnerOrManager("repair")).toBe(false);
  });
  it("blank turns empty text into null", () => {
    expect([blank("  "), blank(undefined), blank(" a ")]).toEqual([null, null, "a"]);
  });
});

describe("form schemas (unchanged from the old actions)", () => {
  it("credit limit: missing stays undefined, empty is null, text becomes a number", () => {
    expect(CustomerSchema.parse({ name: "A" }).creditLimit).toBeUndefined();
    expect(CustomerSchema.parse({ name: "A", creditLimit: "" }).creditLimit).toBeNull();
    expect(CustomerSchema.parse({ name: "A", creditLimit: "250" }).creditLimit).toBe(250);
    expect(CustomerSchema.safeParse({ name: "A", creditLimit: "-1" }).success).toBe(false);
  });
  it("payments and write-offs need a positive amount", () => {
    expect(PaymentSchema.safeParse({ customerId: "c1", amount: "0" }).success).toBe(false);
    expect(PaymentSchema.parse({ customerId: "c1", amount: "60" }).amount).toBe(60);
    expect(WriteOffSchema.safeParse({ customerId: "c1", amount: 5, reason: "  " }).success).toBe(false);
  });
});
