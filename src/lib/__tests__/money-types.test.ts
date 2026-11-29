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
  sanitizeAmountInput,
  shouldPoll,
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
    expect(sanitizeAmountInput("12,345")).toBe("12.34");
    expect(sanitizeAmountInput("a1b2")).toBe("12");
    expect(sanitizeAmountInput("1.2.3")).toBe("1.23");
  });
});

describe("classifyPayError", () => {
  it("wrong PIN is a 403 without a code", () => {
    expect(classifyPayError({ status: 403, message: "Invalid PIN" }).reason).toBe("invalid_pin");
  });
  it("locked PIN reports minutes", () => {
    const r = classifyPayError({ status: 403, code: "pin_locked", body: { retry_after: 600 } });
    expect(r).toEqual({ reason: "pin_locked", minutes: 10 });
    expect(classifyPayError({ status: 403, code: "pin_locked", body: { retry_after: 5 } }).minutes).toBe(1);
  });
  it("PIN not set up / exceeds / method unavailable", () => {
    expect(classifyPayError({ status: 400, message: "PIN not set up" }).reason).toBe("pin_not_set_up");
    expect(classifyPayError({ status: 400, message: "Amount exceeds outstanding dues" }).reason).toBe("exceeds");
    expect(classifyPayError({ status: 400, code: "method_unavailable", message: "x" }).reason).toBe("method_unavailable");
  });
  it("our role guard is forbidden, not a wrong PIN", () => {
    expect(classifyPayError({ name: "AuthError", status: 403 }).reason).toBe("forbidden");
  });
  it("anything else keeps the server message", () => {
    expect(classifyPayError({ status: 502, message: "provider down" })).toEqual({ reason: "error", message: "provider down" });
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
