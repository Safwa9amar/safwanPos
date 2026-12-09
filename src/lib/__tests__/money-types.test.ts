import { describe, expect, it } from "vitest";

import {
  availableMethods,
  belowMethodMin,
  checkPayAmount,
  classifyPayError,
  commissionPercent,
  defaultPayAmount,
  duesStatusTone,
  earningsParams,
  earningsSearchString,
  filterByPeriod,
  filterOperations,
  isAwaitingConfirmation,
  operationTotals,
  parseEarningsSearch,
  paymentTone,
  nextAmountInput,
  pendingOnlinePaymentHref,
  rejectedReasonKey,
  sanitizeAmountInput,
  shouldPoll,
  waitingManualRequests,
  toDuesOverview,
  toDuesTransaction,
  type ApiDues,
  type ApiDuesPayment,
  type ApiOperation,
  type ApiPaymentMethod,
} from "@/lib/blink/types/money";

const pay = (over: Partial<ApiDuesPayment> = {}): ApiDuesPayment => ({
  id: "abcdef12-0000-0000-0000-000000000000",
  store_id: "s1",
  store_name: "Shop",
  amount: 1500,
  fees: 30,
  method: "ccp",
  status: "pending",
  created_at: "2026-11-29T10:00:00.000Z",
  ...over,
});

const gw = (id: ApiPaymentMethod["id"], min: number | null = null): ApiPaymentMethod => ({
  id,
  provider: "chargily",
  label: id,
  test_mode: false,
  min_amount: min,
  currency: "DZD",
  dzd_rate: null,
});

describe("dues overview", () => {
  it("maps stores, payments and the commission percent", () => {
    const api: ApiDues = {
      total_dues: 1200.5,
      commission_rate: 0.05,
      stores: [{ store_id: "s1", store_name: "Shop", total_profit: 5000, dues_payable: 1200.5, fees: 12 }],
      payments: [pay()],
    };
    const o = toDuesOverview(api);
    expect(o.commissionPercent).toBe(5);
    expect(o.stores[0]).toMatchObject({ storeId: "s1", duesPayable: 1200.5, fees: 12, totalProfit: 5000 });
    expect(o.transactions[0]).toMatchObject({ amount: 1500, fees: 30, total: 1530 });
  });

  it("commissionPercent tolerates fractions, percents and junk", () => {
    expect(commissionPercent(0.075)).toBe(7.5);
    expect(commissionPercent(5)).toBe(5);
    expect(commissionPercent(0)).toBe(0);
    expect(commissionPercent(NaN)).toBe(0);
  });

  it("payments are shown as positive amounts", () => {
    expect(toDuesTransaction(pay({ amount: -200 })).amount).toBe(200);
  });
});

describe("status mapping", () => {
  it("tones", () => {
    expect(duesStatusTone("completed")).toBe("success");
    expect(duesStatusTone("cancelled")).toBe("destructive");
    expect(duesStatusTone("reversed")).toBe("destructive");
    expect(duesStatusTone("pending")).toBe("warning");
    expect(duesStatusTone("review")).toBe("warning");
    expect(paymentTone("paid")).toBe("success");
    expect(paymentTone("pending")).toBe("warning");
    expect(paymentTone("expired")).toBe("destructive");
  });
  it("awaiting confirmation = pending or review", () => {
    expect(isAwaitingConfirmation("pending")).toBe(true);
    expect(isAwaitingConfirmation("review")).toBe(true);
    expect(isAwaitingConfirmation("completed")).toBe(false);
  });
});

describe("payment methods", () => {
  const label = (m: ApiPaymentMethod) => m.label.toUpperCase();

  it("lists enabled gateways and the manual methods", () => {
    const r = availableMethods(
      [gw("edahabia"), gw("cib")],
      [
        { id: "cash_office", label: "Cash" },
        { id: "ccp", label: "CCP" },
      ],
      label
    );
    expect(r.online.map((m) => m.id)).toEqual(["edahabia", "cib"]);
    expect(r.manual.map((m) => m.id)).toEqual(["cash_office", "ccp"]);
    expect(r.online[0].label).toBe("EDAHABIA");
  });

  it("drops a manual entry that shares a gateway id", () => {
    const r = availableMethods([gw("cib")], [{ id: "cib", label: "x" }, { id: "edahabia", label: "y" }, { id: "ccp", label: "CCP" }], label);
    expect(r.manual.map((m) => m.id)).toEqual(["ccp"]);
  });

  it("no gateways enabled -> manual only", () => {
    const r = availableMethods([], [{ id: "ccp", label: "CCP" }], label);
    expect(r.online).toEqual([]);
    expect(r.manual).toHaveLength(1);
  });

  it("flags an amount under the provider minimum", () => {
    expect(belowMethodMin(gw("cib", 500), 400)).toBe(true);
    expect(belowMethodMin(gw("cib", 500), 500)).toBe(false);
    expect(belowMethodMin(gw("cib", null), 1)).toBe(false);
  });
});

describe("pay amount rules", () => {
  it("requires a positive amount", () => {
    expect(checkPayAmount(0, 5000).issue).toBe("empty");
  });
  it("min is 1000 unless the balance is smaller", () => {
    expect(checkPayAmount(500, 5000).issue).toBe("below_min");
    expect(checkPayAmount(1000, 5000).ok).toBe(true);
    expect(checkPayAmount(223.15, 223.15).ok).toBe(true);
    expect(checkPayAmount(100, 223.15).issue).toBe("below_min");
  });
  it("cannot exceed the outstanding dues", () => {
    expect(checkPayAmount(5001, 5000).issue).toBe("exceeds_dues");
    expect(checkPayAmount(5000.004, 5000).ok).toBe(true);
  });
  it("defaults to the dues capped at 5000", () => {
    expect(defaultPayAmount(12000)).toBe(5000);
    expect(defaultPayAmount(223.15)).toBe(223.15);
    expect(defaultPayAmount(-3)).toBe(0);
  });
  it("sanitizes the amount field", () => {
    expect(sanitizeAmountInput("a1b2")).toBe("12");
    expect(sanitizeAmountInput("12.345")).toBe("12345");
    expect(sanitizeAmountInput("12.3456")).toBe("12.34");
    expect(sanitizeAmountInput("1.2.3")).toBe("12.3");
    expect(sanitizeAmountInput("")).toBe("");
    expect(sanitizeAmountInput("1.")).toBe("1.");
    expect(sanitizeAmountInput(".5")).toBe(".5");
  });
  it("reads a lone separator before exactly 3 digits as thousands", () => {
    expect(sanitizeAmountInput("1,500")).toBe("1500");
    expect(sanitizeAmountInput("1.500")).toBe("1500");
    expect(sanitizeAmountInput("12,345")).toBe("12345");
    expect(sanitizeAmountInput("1,234,567")).toBe("1234567");
    expect(sanitizeAmountInput("1.234.567")).toBe("1234567");
    expect(sanitizeAmountInput("0.500")).toBe("0.50");
    expect(sanitizeAmountInput("1234,500")).toBe("1234.50");
  });
  it("otherwise the LAST separator is the decimal one", () => {
    expect(sanitizeAmountInput("1.500,50")).toBe("1500.50");
    expect(sanitizeAmountInput("1,500.50")).toBe("1500.50");
    expect(sanitizeAmountInput("12,5")).toBe("12.5");
    expect(sanitizeAmountInput("12.5")).toBe("12.5");
    expect(sanitizeAmountInput("1,50")).toBe("1.50");
    expect(sanitizeAmountInput("1,234.5")).toBe("1234.5");
  });
  it("converts Arabic-Indic and Eastern Arabic digits and the Arabic separators", () => {
    expect(sanitizeAmountInput("١٢٣٤")).toBe("1234");
    expect(sanitizeAmountInput("۱۲۳۴")).toBe("1234");
    expect(sanitizeAmountInput("١٢٫٥")).toBe("12.5");
    expect(sanitizeAmountInput("١٬٥٠٠")).toBe("1500");
    expect(sanitizeAmountInput("١٫٥٠٠٫٥٠".replace(/٫(?=٥٠٠٫)/, "٫"))).toBe("1500.50");
    expect(sanitizeAmountInput("12،5")).toBe("12.5");
  });
  it("drops thousands spaces and apostrophes", () => {
    expect(sanitizeAmountInput("1 500")).toBe("1500");
    expect(sanitizeAmountInput("1\u00A0500")).toBe("1500");
    expect(sanitizeAmountInput("1\u202F500,5")).toBe("1500.5");
    expect(sanitizeAmountInput("1'500")).toBe("1500");
    expect(sanitizeAmountInput("1\u2019500.25")).toBe("1500.25");
  });
  it("ignores a third decimal digit typed after two (it would re-read as thousands)", () => {
    expect(nextAmountInput("1.50", "1.500")).toBe("1.50");
    expect(nextAmountInput("1.5", "1.50")).toBe("1.50");
    expect(nextAmountInput("1500", "15005")).toBe("15005");
    expect(nextAmountInput("1.50", "1,500")).toBe("1500");
  });
  it("ignores a second separator typed in decimal mode (never multiplies the amount)", () => {
    expect(nextAmountInput("12.50", "12.50,")).toBe("12.50");
    expect(nextAmountInput("12.50", "12.50.")).toBe("12.50");
    expect(nextAmountInput("1.50", "1.50\u066B")).toBe("1.50");
    expect(nextAmountInput("1.5", "1.5,")).toBe("1.5");
  });
  it("ignores an Arabic-Indic third decimal digit", () => {
    expect(nextAmountInput("1.50", "1.50\u0660")).toBe("1.50");
    expect(nextAmountInput("1.50", "1.50\u0665")).toBe("1.50");
  });
  it("caps decimals at 2 wherever the digit is inserted", () => {
    expect(nextAmountInput("1.50", "1.550")).toBe("1.50");
    expect(nextAmountInput("1.50", "1.150")).toBe("1.50");
    expect(nextAmountInput("1.50", "91.50")).toBe("91.50");
  });
  it("typing 1 . 5 0 0 ends at 1.50, never 1500", () => {
    let v = "";
    for (const raw of ["1", "1.", "1.5", "1.50", "1.500"]) v = nextAmountInput(v, raw);
    expect(v).toBe("1.50");
  });
  it("types whole numbers digit by digit", () => {
    let v = "";
    for (const raw of ["1", "15", "150", "1500"]) v = nextAmountInput(v, raw);
    expect(v).toBe("1500");
  });
  it("types a comma decimal and small decimals", () => {
    let v = "";
    for (const raw of ["1", "1,", "1,5"]) v = nextAmountInput(v, raw);
    expect(v).toBe("1.5");
    v = "";
    for (const raw of ["0", "0.", "0.0", "0.05"]) v = nextAmountInput(v, raw);
    expect(v).toBe("0.05");
  });
  it("backspaces from 1.50 down to 1", () => {
    expect(nextAmountInput("1.50", "1.5")).toBe("1.5");
    expect(nextAmountInput("1.5", "1.")).toBe("1.");
    expect(nextAmountInput("1.", "1")).toBe("1");
  });
  it("reads thousands separators only on a paste", () => {
    expect(nextAmountInput("", "1 500,00")).toBe("1500.00");
    expect(nextAmountInput("", "\u0661\u066C\u0665\u0660\u0660")).toBe("1500");
    expect(nextAmountInput("", "1.500")).toBe("1500");
    expect(nextAmountInput("", "1.500,50")).toBe("1500.50");
    expect(nextAmountInput("7", "1.500,50")).toBe("1500.50");
  });
});

describe("classifyPayError (403 / conflict)", () => {
  it("a coded 403 that is not a wrong PIN is forbidden, a codeless one is a wrong PIN", () => {
    expect(classifyPayError({ name: "BlinkApiError", status: 403, code: "something_else" }).reason).toBe("forbidden");
    expect(classifyPayError({ name: "BlinkApiError", status: 403, body: { attempts_left: 2 } })).toEqual({ reason: "invalid_pin", attemptsLeft: 2 });
  });
  it("maps client_ref_conflict (a renewed key, not retry-safe)", () => {
    const r = classifyPayError({ name: "BlinkApiError", status: 409, code: "client_ref_conflict" });
    expect(r).toEqual({ reason: "client_ref_conflict" });
  });
});

describe("classifyPayError", () => {
  it("wrong PIN is a 403 without a code", () => {
    expect(classifyPayError({ name: "BlinkApiError", status: 403, message: "Invalid PIN" }).reason).toBe("invalid_pin");
  });
  it("locked PIN reports minutes", () => {
    const r = classifyPayError({ name: "BlinkApiError", status: 403, code: "pin_locked", body: { retry_after: 600 } });
    expect(r).toEqual({ reason: "pin_locked", minutes: 10 });
    expect(classifyPayError({ name: "BlinkApiError", status: 403, code: "pin_locked", body: { retry_after: 5 } }).minutes).toBe(1);
  });
  it("PIN not set up / exceeds / method unavailable", () => {
    const b = { name: "BlinkApiError", status: 400 };
    expect(classifyPayError({ ...b, message: "PIN not set up" }).reason).toBe("pin_not_set_up");
    expect(classifyPayError({ ...b, message: "Amount exceeds outstanding dues" }).reason).toBe("exceeds");
    expect(classifyPayError({ ...b, code: "method_unavailable", message: "x" }).reason).toBe("method_unavailable");
  });
  it("our role guard is forbidden, not a wrong PIN", () => {
    expect(classifyPayError({ name: "AuthError", status: 403 }).reason).toBe("forbidden");
  });
  it("wrong PIN carries the tries left", () => {
    const r = classifyPayError({ name: "BlinkApiError", status: 403, message: "Invalid PIN", body: { attempts_left: 2 } });
    expect(r).toEqual({ reason: "invalid_pin", attemptsLeft: 2 });
  });
  it("pin_reset_required is not a wrong PIN", () => {
    expect(classifyPayError({ name: "BlinkApiError", status: 403, code: "pin_reset_required", message: "x" }).reason).toBe("pin_reset_required");
  });
  it("maps the dues/pay error codes", () => {
    const blink = (status: number, code: string, body: Record<string, unknown> = {}) => classifyPayError({ name: "BlinkApiError", status, code, message: "raw", body });
    expect(blink(409, "payment_pending", { pending_amount: 3000, outstanding: 5000 })).toEqual({ reason: "payment_pending", pendingAmount: 3000, outstanding: 5000 });
    expect(blink(400, "dues_min_amount", { limit: 1000 })).toEqual({ reason: "min_amount", limit: 1000 });
    expect(blink(400, "online_min_amount", { limit: 500 })).toEqual({ reason: "online_min_amount", limit: 500 });
    expect(blink(400, "method_unavailable").reason).toBe("method_unavailable");
    expect(blink(404, "store_not_found").reason).toBe("store_not_found");
    expect(blink(400, "exceeds_outstanding").reason).toBe("exceeds");
    expect(blink(502, "gateway_error")).toEqual({ reason: "gateway_error" });
    expect(blink(403, "pin_locked", { retry_after: 120 })).toEqual({ reason: "pin_locked", minutes: 2 });
  });
  it("status 0 / 503 / 504 are network faults to retry with the same key", () => {
    expect(classifyPayError({ name: "BlinkApiError", status: 0, message: "fetch failed" })).toEqual({ reason: "network", retrySafe: true });
    expect(classifyPayError({ name: "BlinkApiError", status: 503, message: "x" }).reason).toBe("network");
    expect(classifyPayError({ name: "BlinkApiError", status: 502, message: "bad gateway" })).toEqual({ reason: "gateway_error" });
  });
  it("never forwards raw text: unknown errors are a bare reason", () => {
    expect(classifyPayError({ name: "BlinkApiError", status: 418, message: "teapot" })).toEqual({ reason: "error", retrySafe: false });
    expect(classifyPayError(new Error("secret internals"))).toEqual({ reason: "error", retrySafe: true });
    expect(JSON.stringify(classifyPayError({ name: "BlinkApiError", status: 500, message: "db exploded" }))).not.toContain("db exploded");
  });
});

describe("transactions period filter", () => {
  const now = Date.parse("2026-11-29T12:00:00.000Z");
  const txs = [
    toDuesTransaction(pay({ id: "a", created_at: "2026-11-29T08:00:00.000Z" })),
    toDuesTransaction(pay({ id: "b", created_at: "2026-11-25T08:00:00.000Z" })),
    toDuesTransaction(pay({ id: "c", created_at: "2026-11-01T08:00:00.000Z" })),
    toDuesTransaction(pay({ id: "d", created_at: "2025-01-01T08:00:00.000Z" })),
  ];
  it("rolling windows", () => {
    expect(filterByPeriod(txs, "all", now)).toHaveLength(4);
    expect(filterByPeriod(txs, "today", now).map((t) => t.id)).toEqual(["a"]);
    expect(filterByPeriod(txs, "week", now).map((t) => t.id)).toEqual(["a", "b"]);
    expect(filterByPeriod(txs, "month", now).map((t) => t.id)).toEqual(["a", "b", "c"]);
  });
});

describe("payment polling", () => {
  it("polls while pending inside the 3 minute window only", () => {
    const t0 = 1_000_000;
    expect(shouldPoll("pending", t0, t0 + 1000)).toBe(true);
    expect(shouldPoll(undefined, t0, t0 + 1000)).toBe(true);
    expect(shouldPoll("pending", t0, t0 + 3 * 60 * 1000)).toBe(false);
    expect(shouldPoll("paid", t0, t0 + 1000)).toBe(false);
  });
});

describe("earnings query", () => {
  it("defaults to this month / all stores", () => {
    expect(parseEarningsSearch({})).toEqual({ period: "this_month", scope: "all" });
    expect(parseEarningsSearch({ period: "nope" })).toEqual({ period: "this_month", scope: "all" });
  });
  it("keeps a valid custom range (swapping a reversed one)", () => {
    expect(parseEarningsSearch({ period: "custom", from: "2026-11-10", to: "2026-11-01" })).toEqual({
      period: "custom",
      from: "2026-11-01",
      to: "2026-11-10",
      scope: "all",
    });
    expect(parseEarningsSearch({ period: "custom" })).toEqual({ period: "this_month", scope: "all" });
  });
  it("round-trips through the query string", () => {
    const q = { period: "custom" as const, from: "2026-11-01", to: "2026-11-10", scope: "abc" };
    const s = earningsSearchString(q);
    const sp = Object.fromEntries(new URLSearchParams(s.slice(1)));
    expect(parseEarningsSearch(sp)).toEqual(q);
    expect(earningsSearchString({ period: "this_month", scope: "all" })).toBe("");
  });
  it("custom range sends [start, day after end) and the store id", () => {
    const p = earningsParams({ period: "custom", from: "2026-11-01", to: "2026-11-10", scope: "s1" });
    expect(p.period).toBe("custom");
    expect(p.store_id).toBe("s1");
    const from = new Date(p.from);
    const to = new Date(p.to);
    expect(to.getTime() - from.getTime()).toBe(10 * 24 * 60 * 60 * 1000);
    expect(earningsParams({ period: "today", scope: "all" })).toEqual({ period: "today" });
  });
});

describe("operations list", () => {
  const op = (over: Partial<ApiOperation>): ApiOperation => ({
    id: "11111111",
    type: "sale",
    reference: "A100",
    store_id: "s1",
    store_name: "Main",
    created_at: "2026-11-29T10:00:00.000Z",
    amount: 1000,
    status: "completed",
    ...over,
  });
  const ops = [
    op({ id: "1", reference: "A100" }),
    op({ id: "2", type: "dues", reference: null, store_name: "Annex", amount: -500, status: "pending" }),
    op({ id: "3", type: "refund", reference: "A101", amount: -200, status: "cancelled" }),
  ];
  it("filters by type, status and search", () => {
    expect(filterOperations(ops, { type: "dues", status: "all", query: "" }).map((o) => o.id)).toEqual(["2"]);
    expect(filterOperations(ops, { type: "all", status: "cancelled", query: "" }).map((o) => o.id)).toEqual(["3"]);
    expect(filterOperations(ops, { type: "all", status: "all", query: "annex" }).map((o) => o.id)).toEqual(["2"]);
    expect(filterOperations(ops, { type: "all", status: "all", query: "a10" }).map((o) => o.id)).toEqual(["1", "3"]);
  });
  it("totals money in / out / net", () => {
    expect(operationTotals(ops)).toEqual({ credit: 1000, debit: 700, net: 300 });
  });
});

describe("dues rows: online payment id, waiting requests, reasons", () => {
  const row = (over: Partial<ApiDuesPayment>) => toDuesTransaction(pay(over));
  it("keeps the payment id of an online row", () => {
    expect(row({ method: "card", payment_id: "pp-1" }).paymentId).toBe("pp-1");
    expect(row({ method: "ccp" }).paymentId).toBeNull();
  });
  it("links only a still-pending online payment to its status page", () => {
    expect(pendingOnlinePaymentHref(row({ method: "card", payment_id: "pp 1", status: "pending" }))).toBe("/blink-cash/payments/pp%201");
    expect(pendingOnlinePaymentHref(row({ method: "card", payment_id: "pp-1", status: "completed" }))).toBeNull();
    expect(pendingOnlinePaymentHref(row({ method: "card", payment_id: null, status: "pending" }))).toBeNull();
    expect(pendingOnlinePaymentHref(row({ method: "ccp", payment_id: "pp-1", status: "pending" }))).toBeNull();
  });
  it("lists the manual requests waiting for finance (optionally for one store)", () => {
    const txs = [
      row({ id: "a", method: "ccp", status: "pending", store_id: "s1" }),
      row({ id: "b", method: "baridimob", status: "review", store_id: "s2" }),
      row({ id: "c", method: "card", status: "pending", store_id: "s1" }),
      row({ id: "d", method: "ccp", status: "completed", store_id: "s1" }),
    ];
    expect(waitingManualRequests(txs, null).map((t) => t.id)).toEqual(["a", "b"]);
    expect(waitingManualRequests(txs, "s1").map((t) => t.id)).toEqual(["a"]);
  });
  it("a store-scoped request also counts account-wide pending rows (no store), like the server", () => {
    const txs = [
      row({ id: "a", method: "ccp", status: "pending", store_id: "s1" }),
      row({ id: "w", method: "ccp", status: "pending", store_id: null }),
      row({ id: "b", method: "ccp", status: "pending", store_id: "s2" }),
    ];
    expect(waitingManualRequests(txs, "s1").map((t) => t.id)).toEqual(["a", "w"]);
  });
  it("translates only the reason codes the server writes", () => {
    expect(rejectedReasonKey("provider_error")).toBe("money.reason_provider_error");
    expect(rejectedReasonKey("canceled_by_user")).toBe("money.reason_canceled_by_user");
    expect(rejectedReasonKey("Receipt unreadable")).toBeNull();
  });
});
