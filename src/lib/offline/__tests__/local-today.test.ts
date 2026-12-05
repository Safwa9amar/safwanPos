import { describe, expect, it } from "vitest";

import { soldToday, startOfLocalDay, type TodaySale } from "@/lib/offline/local-today";

const sale = (date: Date, total: number, over: Partial<TodaySale> = {}): TodaySale => ({
  id: `s-${date.getTime()}-${total}`,
  saleDate: date,
  totalAmount: total,
  discount: 0,
  paymentType: "CASH",
  items: [{ quantity: 1 }],
  cancellation: null,
  ...over,
});
const now = new Date(2026, 11, 10, 15, 0, 0);

describe("soldToday", () => {
  it("counts today's sales by payment type, revenue net of the discount, items as quantities", () => {
    const r = soldToday(
      [
        sale(new Date(2026, 11, 10, 9, 0), 500, { discount: 50, items: [{ quantity: 2 }, { quantity: 1 }] }),
        sale(new Date(2026, 11, 10, 14, 59), 120, { paymentType: "CARD" }),
        sale(new Date(2026, 11, 10, 11, 0), 80, { paymentType: "CREDIT", items: [{ quantity: 0.5 }] }),
      ],
      now
    );
    expect(r.count).toBe(3);
    expect(r.items).toBe(4.5);
    expect(r.total).toBe(650);
    expect(r.byPayment).toEqual({ CASH: { count: 1, total: 450 }, CARD: { count: 1, total: 120 }, CREDIT: { count: 1, total: 80 } });
  });
  it("is zero with no sales", () => {
    expect(soldToday([], now)).toEqual({ count: 0, items: 0, total: 0, byPayment: { CASH: { count: 0, total: 0 }, CARD: { count: 0, total: 0 }, CREDIT: { count: 0, total: 0 } } });
  });
  it("leaves out cancelled sales and refused ones", () => {
    const cancelled = sale(new Date(2026, 11, 10, 9, 0), 100, { cancellation: { at: new Date(), reason: "x", note: null, byName: "o" } });
    const refused = sale(new Date(2026, 11, 10, 10, 0), 200);
    const kept = sale(new Date(2026, 11, 10, 11, 0), 300);
    const r = soldToday([cancelled, refused, kept], now, { refusedIds: new Set([refused.id]) });
    expect(r.count).toBe(1);
    expect(r.total).toBe(300);
  });
  it("rounds away floating point noise", () => {
    const r = soldToday([sale(now, 0.1), sale(now, 0.2)], now);
    expect(r.total).toBe(0.3);
    expect(r.byPayment.CASH.total).toBe(0.3);
  });
  it("accepts sale dates that came back from storage as strings", () => {
    const s = { ...sale(new Date(2026, 11, 10, 9, 0), 10), saleDate: new Date(2026, 11, 10, 9, 0).toISOString() as unknown as Date };
    expect(soldToday([s], now).count).toBe(1);
  });
});

describe("around midnight in the PC's timezone", () => {
  it("one minute before midnight is still yesterday's, midnight sharp is today's", () => {
    const sales = [sale(new Date(2026, 11, 9, 23, 59, 59, 999), 1), sale(new Date(2026, 11, 10, 0, 0, 0, 0), 2), sale(new Date(2026, 11, 10, 23, 59, 59, 999), 4), sale(new Date(2026, 11, 11, 0, 0, 0, 0), 8)];
    expect(soldToday(sales, now).total).toBe(6);
  });
  it("the same instant belongs to different days when the clock passes midnight", () => {
    const s = [sale(new Date(2026, 11, 10, 23, 30), 10)];
    expect(soldToday(s, new Date(2026, 11, 10, 23, 59)).count).toBe(1);
    expect(soldToday(s, new Date(2026, 11, 11, 0, 1)).count).toBe(0);
  });
  it("uses the local day, not the UTC day", () => {
    const start = startOfLocalDay(new Date(2026, 11, 10, 15));
    expect(start.getHours()).toBe(0);
    expect(start.getDate()).toBe(10);
  });
  it("a 23 h or 25 h day (clock change) still ends at the next local midnight", () => {
    // Local calendar arithmetic, not +24 h: the day after the start is the next local date.
    const r = soldToday([sale(new Date(2026, 2, 29, 23, 30), 5), sale(new Date(2026, 2, 30, 0, 30), 7)], new Date(2026, 2, 29, 12));
    expect(r.total).toBe(5);
  });
});
