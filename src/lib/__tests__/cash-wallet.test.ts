import { describe, expect, it } from "vitest";

import {
  balanceBefore,
  balanceOf,
  checkWithdrawAmount,
  classifyWithdrawError,
  clock,
  entryCategory,
  entryExplanationKey,
  isLiveWithdrawal,
  secondsLeft,
  shortRef,
  withdrawQrPayload,
} from "@/lib/blink/types/cash-wallet";
import { entryLabel } from "@/lib/flexy-wallet";

const apiError = (status: number, code?: string, body: Record<string, unknown> = {}, message = "x") => ({ name: "BlinkApiError", status, code, message, body });

describe("Blink Cash wallet helpers", () => {
  it("reads the wallet figures of an entries answer, with or without the held amount", () => {
    expect(balanceOf({ balance: 5000, held: 1200, available: 3800, frozen: false })).toEqual({ balance: 5000, held: 1200, available: 3800, frozen: false });
    // An older server sends the balance alone.
    expect(balanceOf({ balance: 5000 })).toEqual({ balance: 5000, held: 0, available: 5000, frozen: false });
    expect(balanceOf({ balance: 100.1, held: 0.1 }).available).toBe(100);
  });

  it("builds the QR the agent's app reads", () => {
    expect(JSON.parse(withdrawQrPayload("11111111-1111-1111-1111-111111111111"))).toEqual({ pending_id: "11111111-1111-1111-1111-111111111111" });
  });

  it("counts down to the expiry", () => {
    const now = Date.parse("2026-12-12T10:00:00Z");
    expect(secondsLeft("2026-12-12T10:05:00Z", now)).toBe(300);
    expect(secondsLeft("2026-12-12T09:00:00Z", now)).toBe(0);
    expect(secondsLeft(null, now)).toBeNull();
    expect(secondsLeft("nope", now)).toBeNull();
    expect(clock(299)).toBe("04:59");
    expect(clock(0)).toBe("00:00");
  });

  it("a withdrawal is live while pending or in review", () => {
    expect(isLiveWithdrawal({ status: "pending" })).toBe(true);
    expect(isLiveWithdrawal({ status: "review" })).toBe(true);
    expect(isLiveWithdrawal({ status: "completed" })).toBe(false);
    expect(isLiveWithdrawal({ status: "cancelled" })).toBe(false);
  });

  it("checks the amount against the limits and the available balance", () => {
    const s = { min_amount: 500, max_amount: 50_000 };
    expect(checkWithdrawAmount(null, 1000, s)).toBe("empty");
    expect(checkWithdrawAmount(0, 1000, s)).toBe("empty");
    expect(checkWithdrawAmount(499, 1000, s)).toBe("below_min");
    expect(checkWithdrawAmount(60_000, 100_000, s)).toBe("above_max");
    expect(checkWithdrawAmount(1500, 1000, s)).toBe("exceeds_available");
    expect(checkWithdrawAmount(1000, 1000, s)).toBeNull();
    // No settings: the fallback bounds, and still never more than the balance.
    expect(checkWithdrawAmount(50, 1000, null)).toBe("below_min");
    expect(checkWithdrawAmount(900, 1000, null)).toBeNull();
  });

  it("classifies a refused withdrawal without forwarding the server text", () => {
    expect(classifyWithdrawError(apiError(403, undefined, { attempts_left: 2 }))).toEqual({ reason: "invalid_pin", attemptsLeft: 2 });
    expect(classifyWithdrawError(apiError(403, "pin_locked", { retry_after: 125 }))).toEqual({ reason: "pin_locked", minutes: 3 });
    expect(classifyWithdrawError(apiError(403, "wallet_frozen"))).toEqual({ reason: "wallet_frozen" });
    expect(classifyWithdrawError(apiError(403, "pos_token_scope"))).toEqual({ reason: "unavailable" });
    expect(classifyWithdrawError(apiError(403, "pos_role_denied"))).toEqual({ reason: "forbidden" });
    expect(classifyWithdrawError(apiError(403, "account_not_verified"))).toEqual({ reason: "not_verified" });
    expect(classifyWithdrawError(apiError(400, "insufficient_funds"))).toEqual({ reason: "insufficient_funds" });
    expect(classifyWithdrawError(apiError(400, "limit_daily", { limit: 50_000, used: 45_000 }))).toEqual({ reason: "limit_daily", limit: 50_000, used: 45_000 });
    expect(classifyWithdrawError(apiError(400, "limit_min", { limit: 500, used: 0 }))).toEqual({ reason: "limit_min", limit: 500, used: 0 });
    expect(classifyWithdrawError(apiError(400, "pin_required"))).toEqual({ reason: "pin_required" });
    expect(classifyWithdrawError(apiError(400, undefined, {}, "PIN not set up"))).toEqual({ reason: "pin_not_set_up" });
    expect(classifyWithdrawError(apiError(409, "client_ref_conflict"))).toEqual({ reason: "client_ref_conflict" });
    // Unknown outcome: the same key may be sent again.
    expect(classifyWithdrawError(apiError(0))).toEqual({ reason: "network", retrySafe: true });
    expect(classifyWithdrawError(apiError(503))).toEqual({ reason: "network", retrySafe: true });
    expect(classifyWithdrawError(apiError(500))).toEqual({ reason: "error", retrySafe: true });
    expect(classifyWithdrawError(apiError(400))).toEqual({ reason: "error", retrySafe: false });
    expect(classifyWithdrawError(new Error("boom"))).toEqual({ reason: "error", retrySafe: true });
    expect(classifyWithdrawError({ name: "AuthError" })).toEqual({ reason: "forbidden" });
  });

  it("puts every ledger kind in a family and explains it", () => {
    expect(entryCategory("order_earning")).toBe("order");
    expect(entryCategory("flexy_refund")).toBe("flexy");
    expect(entryCategory("topup_online")).toBe("topup");
    expect(entryCategory("withdrawal")).toBe("withdrawal");
    expect(entryCategory("adjustment")).toBe("staff");
    expect(entryCategory("something_new")).toBe("other");
    expect(entryExplanationKey({ kind: "order_earning", amount: 900 })).toBe("money.wallet_what_order_earning");
    expect(entryExplanationKey({ kind: "adjustment", amount: 100 })).toBe("money.wallet_what_staff_credit");
    expect(entryExplanationKey({ kind: "adjustment", amount: -100 })).toBe("money.wallet_what_staff_debit");
    expect(entryExplanationKey({ kind: "something_new", amount: 1 })).toBe("money.wallet_what_other");
  });

  it("labels the order and withdrawal lines", () => {
    expect(
      entryLabel({ kind: "order_earning", amount: 900, memo: null, order: null, store_order: { id: "o1", type: "merchant", store_name: "Sinta", subtotal: 1000, status: "delivered" } })
    ).toEqual({ key: "flexy.wallet.kind.order_earning", note: "Sinta" });
    expect(entryLabel({ kind: "order_earning", amount: 900, memo: null, order: null })).toEqual({ key: "flexy.wallet.kind.order_earning", note: null });
    expect(
      entryLabel({
        kind: "withdrawal",
        amount: -2000,
        memo: null,
        order: null,
        transaction: { id: "t1", type: "withdrawal", status: "completed", method: "agent", amount: 2000, fees: 40, total: 1960, completed_at: null, shop_name: "Kiosque Amine" },
      })
    ).toEqual({ key: "flexy.wallet.kind.withdrawal", note: "Kiosque Amine" });
    expect(entryLabel({ kind: "opening_balance", amount: 10, memo: null, order: null }).key).toBe("flexy.wallet.kind.opening_balance");
  });

  it("derives the balance before a line and a short reference", () => {
    expect(balanceBefore({ amount: -98.5, balance_after: 901.5 })).toBe(1000);
    expect(balanceBefore({ amount: 900, balance_after: 900 })).toBe(0);
    expect(shortRef("a1b2c3d4-e5f6-7890-abcd-ef0123456789")).toBe("#A1B2C3D4");
  });
});
