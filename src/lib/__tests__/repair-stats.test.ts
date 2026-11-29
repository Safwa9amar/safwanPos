import { describe, expect, it } from "vitest";

import { computeRepairStats, median, type RepairStatsJob } from "../repair-stats";

const d = (s: string) => new Date(`${s}T12:00:00`);

function job(overrides: Partial<RepairStatsJob>): RepairStatsJob {
  return {
    status: "RECEIVED",
    deviceModel: "iPhone 13",
    warrantyOfId: null,
    createdAt: d("2026-09-10"),
    readyAt: null,
    collectedAt: null,
    laborCost: 0,
    discount: 0,
    creditAmount: 0,
    parts: [],
    payments: [],
    ...overrides,
  };
}

const range = { from: new Date("2026-09-01T00:00:00"), to: new Date("2026-09-30T23:59:59") };
const now = d("2026-09-29");

describe("median", () => {
  it("handles empty, odd and even lists", () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe("computeRepairStats", () => {
  it("counts money on collection, not on drop-off", () => {
    const stats = computeRepairStats(
      [
        // Dropped off last month, collected this month: counts as revenue.
        job({
          status: "COLLECTED",
          createdAt: d("2026-08-28"),
          readyAt: d("2026-09-01"),
          collectedAt: d("2026-09-02"),
          laborCost: 1000,
          parts: [{ quantity: 1, unitCost: 3000, unitPrice: 5000 }],
          creditAmount: 500,
        }),
        // Received this month, still open: counts as intake only.
        job({ status: "IN_REPAIR", laborCost: 2000 }),
      ],
      [],
      range,
      now
    );
    expect(stats).toMatchObject({
      received: 1,
      collected: 1,
      revenue: 6000,
      partsCost: 3000,
      profit: 3000,
      averageTicket: 6000,
      creditGiven: 500,
      medianTurnaroundDays: 4,
    });
    expect(stats.seriesUnit).toBe("day");
    expect(stats.series).toHaveLength(30);
    expect(stats.series.find((b) => b.key === "2026-09-02")).toMatchObject({ collected: 1, revenue: 6000 });
    expect(stats.series.find((b) => b.key === "2026-09-10")).toMatchObject({ received: 1, revenue: 0 });
  });

  it("nets counter payments by method and ignores those outside the period", () => {
    const stats = computeRepairStats(
      [],
      [
        { kind: "DEPOSIT", amount: 1000, method: "CASH", createdAt: d("2026-09-05") },
        { kind: "REFUND", amount: 200, method: "CASH", createdAt: d("2026-09-06") },
        { kind: "PAYMENT", amount: 700, method: "CARD", createdAt: d("2026-09-07") },
        { kind: "PAYMENT", amount: 999, method: "CASH", createdAt: d("2026-08-31") },
      ],
      range,
      now
    );
    expect(stats.cashTaken).toBe(800);
    expect(stats.cardTaken).toBe(700);
  });

  it("groups device models regardless of case and spacing", () => {
    const stats = computeRepairStats(
      [
        job({ deviceModel: "iPhone 13 Pro" }),
        job({ deviceModel: " iphone  13 pro" }),
        job({ deviceModel: "Galaxy S22" }),
      ],
      [],
      range,
      now
    );
    expect(stats.topDevices[0]).toMatchObject({ model: "iPhone 13 Pro", count: 2 });
    expect(stats.topDevices).toHaveLength(2);
  });

  it("reports what is in the shop right now", () => {
    const stats = computeRepairStats(
      [
        job({ status: "READY", createdAt: d("2026-09-01"), readyAt: d("2026-09-10"), laborCost: 1500, payments: [{ kind: "DEPOSIT", amount: 500 }] }),
        job({ status: "READY", readyAt: d("2026-09-27") }),
        // A deposit ahead of the charges is not owed back as a negative.
        job({ status: "WAITING_PARTS", payments: [{ kind: "DEPOSIT", amount: 800 }] }),
        job({ status: "CANCELLED" }),
      ],
      [],
      range,
      now
    );
    expect(stats.openCount).toBe(3);
    expect(stats.openByStatus).toEqual([
      { status: "WAITING_PARTS", count: 1 },
      { status: "READY", count: 2 },
    ]);
    expect(stats.openBalanceDue).toBe(1000);
    expect(stats.stalePickups).toBe(1);
    expect(stats.oldestOpenDays).toBe(28);
    expect(stats.cancelled).toBe(1);
  });

  it("counts warranty returns opened in the period", () => {
    const stats = computeRepairStats([job({ warrantyOfId: "abc" }), job({})], [], range, now);
    expect(stats.warrantyReturns).toBe(1);
  });

  it("switches to monthly buckets for a long period", () => {
    const stats = computeRepairStats(
      [job({ status: "COLLECTED", collectedAt: d("2026-03-15"), laborCost: 100 })],
      [],
      { from: new Date("2026-01-01T00:00:00"), to: new Date("2026-12-31T23:59:59") },
      now
    );
    expect(stats.seriesUnit).toBe("month");
    expect(stats.series).toHaveLength(12);
    expect(stats.series[2]).toMatchObject({ key: "2026-03", collected: 1, revenue: 100 });
  });
});
