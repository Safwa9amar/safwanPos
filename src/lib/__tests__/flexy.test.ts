import { describe, expect, it } from "vitest";

import {
  detectOperator,
  errorKey,
  formatLocalNumber,
  groupKey,
  isCompleteNumber,
  isOpenStatus,
  merchantPrice,
  nationalDigits,
  numberMatchesOperator,
  priceSummary,
  statusTone,
  topupSchema,
} from "@/lib/flexy";

const OPS = [
  { key: "mobilis", first_number: ["06"], number_length: [10] },
  { key: "djezzy", first_number: ["07"], number_length: [10] },
  { key: "ooredoo", first_number: ["05"], number_length: [10] },
];

describe("operator detection from the prefix", () => {
  it("detects while typing", () => {
    expect(detectOperator("0", OPS)).toBeNull();
    expect(detectOperator("07", OPS)).toBe("djezzy");
    expect(detectOperator("0771 23", OPS)).toBe("djezzy");
    expect(detectOperator("0661234567", OPS)).toBe("mobilis");
    expect(detectOperator("+213 555 12 34 56", OPS)).toBe("ooredoo");
    expect(detectOperator("0412345678", OPS)).toBeNull();
    expect(detectOperator("", OPS)).toBeNull();
  });
  it("falls back to the known prefixes when the catalog sends none", () => {
    expect(detectOperator("0771234567", [{ key: "djezzy", first_number: [] }])).toBe("djezzy");
  });
  it("validates a full number against its operator (length with or without the 0)", () => {
    expect(numberMatchesOperator("0771234567", OPS[1])).toBe(true);
    expect(numberMatchesOperator("771234567", { ...OPS[1], number_length: [9] })).toBe(true);
    expect(numberMatchesOperator("0771234567", OPS[0])).toBe(false);
    expect(numberMatchesOperator("077123456", OPS[1])).toBe(false);
  });
});

describe("phone helpers", () => {
  it("normalises every way of typing a number", () => {
    for (const v of ["0555123456", "0555 12 34 56", "+213555123456", "00213 555 12 34 56", "555123456"]) {
      expect(nationalDigits(v)).toBe("555123456");
    }
    expect(isCompleteNumber("555123456")).toBe(true);
    expect(isCompleteNumber("55512345")).toBe(false);
    expect(isCompleteNumber("155123456")).toBe(false);
  });
  it("groups for display without eating a lone leading zero", () => {
    expect(formatLocalNumber("0")).toBe("0");
    expect(formatLocalNumber("0555123456")).toBe("0555 12 34 56");
    expect(formatLocalNumber("555123456")).toBe("0555 12 34 56");
    expect(formatLocalNumber("")).toBe("");
  });
});

describe("price summary", () => {
  it("customer pays / you pay / profit", () => {
    expect(priceSummary(1000, 975)).toEqual({ customerPays: 1000, youPay: 975, profit: 25 });
    expect(priceSummary(100, 100).profit).toBe(0);
  });
  it("mirrors the server's merchant price", () => {
    expect(merchantPrice(1000, 0)).toBe(1000);
    expect(merchantPrice(1000, 2.5)).toBe(975);
    expect(merchantPrice(100, 150)).toBeGreaterThan(0);
  });
});

describe("top-up form schema", () => {
  const schema = topupSchema(10, 5000);
  it("accepts a valid number and amount", () => {
    expect(schema.safeParse({ phone: "0771234567", value: 500 }).success).toBe(true);
  });
  it("rejects bad numbers and out-of-range amounts", () => {
    expect(schema.safeParse({ phone: "07712", value: 500 }).success).toBe(false);
    expect(schema.safeParse({ phone: "0771234567", value: 9 }).success).toBe(false);
    expect(schema.safeParse({ phone: "0771234567", value: 5001 }).success).toBe(false);
    expect(schema.safeParse({ phone: "0771234567", value: 10.5 }).success).toBe(false);
  });
});

describe("status + errors", () => {
  it("polls only open orders", () => {
    expect(isOpenStatus("pending")).toBe(true);
    expect(isOpenStatus("unknown")).toBe(true);
    expect(isOpenStatus("sent")).toBe(false);
    expect(isOpenStatus("refunded")).toBe(false);
  });
  it("tones", () => {
    expect(statusTone("sent")).toBe("success");
    expect(statusTone("pending")).toBe("warning");
    expect(statusTone("refunded")).toBe("destructive");
  });
  it("maps error codes to message keys, with a generic fallback", () => {
    expect(errorKey("insufficient_balance")).toBe("flexy.error.insufficient_balance");
    expect(errorKey("number_cooldown")).toBe("flexy.error.number_cooldown");
    expect(errorKey("weird")).toBe("flexy.error.generic");
    expect(errorKey(undefined)).toBe("flexy.error.generic");
  });
  it("groups a card key for reading", () => {
    expect(groupKey("AAAA1111BBBB22")).toBe("AAAA 1111 BBBB 22");
    expect(groupKey("AA BB")).toBe("AABB");
  });
});

describe("live Chargily operator shapes", () => {
  it("accepts 0697 19 97 74 for Mobilis when lengths come as strings", () => {
    const mobilis = { key: "mobilis", first_number: ["6"], number_length: ["9"] as unknown as number[] };
    expect(numberMatchesOperator("0697 19 97 74", mobilis)).toBe(true);
    expect(numberMatchesOperator("0797 19 97 74", mobilis)).toBe(false);
  });
});
