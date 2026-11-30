import { describe, expect, it } from "vitest";

import { amountInRange, entryLabel, parseAmount, returnedPaymentId, safeCheckoutUrl, walletErrorKey } from "@/lib/flexy-wallet";

describe("flexy wallet helpers", () => {
  it("parses whole-dinar input", () => {
    expect(parseAmount("5 000")).toBe(5000);
    expect(parseAmount("20000")).toBe(20000);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("12345678901")).toBeNull();
  });

  it("checks the range", () => {
    expect(amountInRange(500)).toBe(true);
    expect(amountInRange(499)).toBe(false);
    expect(amountInRange(200001)).toBe(false);
    expect(amountInRange(null)).toBe(false);
    expect(amountInRange(1000, 1000, 5000)).toBe(true);
  });

  it("only navigates to http(s) checkout urls", () => {
    expect(safeCheckoutUrl("https://pay.chargily.net/x")).toBe("https://pay.chargily.net/x");
    expect(safeCheckoutUrl("javascript:alert(1)")).toBeNull();
    expect(safeCheckoutUrl("nope")).toBeNull();
  });

  it("accepts only a uuid as the returned payment", () => {
    expect(returnedPaymentId("11111111-1111-1111-1111-111111111111")).not.toBeNull();
    expect(returnedPaymentId("../../x")).toBeNull();
    expect(returnedPaymentId(undefined)).toBeNull();
  });

  it("labels ledger lines", () => {
    expect(entryLabel({ kind: "topup_online", amount: 5000, memo: null, order: null }).key).toBe("flexy.wallet.kind.topup_online");
    expect(entryLabel({ kind: "adjustment", amount: 1000, memo: "Cash received", order: null })).toMatchObject({ key: "flexy.wallet.kind.staff_credit", note: "Cash received" });
    expect(entryLabel({ kind: "adjustment", amount: -50, memo: "fix", order: null }).key).toBe("flexy.wallet.kind.staff_debit");
    expect(entryLabel({ kind: "flexy_purchase", amount: -98, memo: "Flexy mobilis", order: { kind: "topup", operator: "mobilis", phone: "0555123456", voucher_name: null } })).toEqual({
      key: "flexy.wallet.kind.flexy_topup",
      params: { operator: "Mobilis" },
      phone: "0555123456",
    });
    expect(entryLabel({ kind: "flexy_purchase", amount: -98, memo: null, order: { kind: "voucher", operator: null, phone: null, voucher_name: "Idoom 500" } }).params).toEqual({ name: "Idoom 500" });
    expect(entryLabel({ kind: "flexy_refund", amount: 98, memo: "Refund: failed", order: null }).key).toBe("flexy.wallet.kind.flexy_refund");
  });

  it("maps error codes", () => {
    expect(walletErrorKey("topup_unavailable")).toBe("flexy.wallet.error.topup_unavailable");
    expect(walletErrorKey("weird")).toBe("flexy.error.generic");
    expect(walletErrorKey(undefined)).toBe("flexy.error.generic");
  });
});
