import { describe, expect, it } from "vitest";

import {
  ageCustomerDebt,
  bucketForAge,
  isOverdue,
  parseDueDateInput,
  toInternationalPhone,
} from "../debt-aging";

const NOW = new Date("2026-09-18T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const sale = (
  id: string,
  ageDays: number,
  unpaid: number,
  dueDate: Date | null = null
) => ({
  id,
  saleDate: daysAgo(ageDays),
  dueDate,
  totalAmount: unpaid + 10,
  discount: 10,
  amountPaid: 0,
});

describe("ageCustomerDebt", () => {
  it("has nothing to age when the balance is zero or in credit", () => {
    expect(ageCustomerDebt(0, [sale("a", 5, 100)], daysAgo(200), NOW).entries).toEqual([]);
    const credit = ageCustomerDebt(-50, [], daysAgo(200), NOW);
    expect(credit.outstanding).toBe(0);
    expect(credit.overdueAmount).toBe(0);
  });

  it("allocates the balance to the most recent credit sales first", () => {
    // 150 owed across sales of 100 (70 days old) and 100 (10 days old): the
    // newer sale is fully unpaid, the older one only half.
    const aging = ageCustomerDebt(
      150,
      [sale("old", 70, 100), sale("new", 10, 100)],
      daysAgo(400),
      NOW
    );
    expect(aging.entries.map((e) => [e.saleId, e.amount])).toEqual([
      ["old", 50],
      ["new", 100],
    ]);
    expect(aging.oldestAgeDays).toBe(70);
    expect(aging.buckets).toEqual({
      current: 100,
      days31to60: 0,
      days61to90: 50,
      over90: 0,
    });
  });

  it("skips sales that were paid in full at the till", () => {
    const paid = { ...sale("paid", 3, 0) };
    const aging = ageCustomerDebt(40, [paid, sale("owed", 20, 40)], daysAgo(90), NOW);
    expect(aging.entries.map((e) => e.saleId)).toEqual(["owed"]);
  });

  it("reports balance no sale accounts for as an opening entry", () => {
    const aging = ageCustomerDebt(130, [sale("a", 5, 30)], daysAgo(120), NOW);
    expect(aging.entries[0]).toMatchObject({ saleId: null, amount: 100, bucket: "over90" });
    expect(aging.outstanding).toBe(130);
  });

  it("uses an explicit due date, and the default term otherwise", () => {
    const aging = ageCustomerDebt(
      300,
      [
        // Explicit due date tomorrow: not overdue even though it is old.
        sale("promised", 45, 100, daysAgo(-1)),
        // No due date, 45 days old: past the 30 day default.
        sale("legacy", 45, 100),
        // No due date, 5 days old: still within the term.
        sale("recent", 5, 100),
      ],
      daysAgo(400),
      NOW
    );
    const overdue = aging.entries.filter((e) => e.overdue).map((e) => e.saleId);
    expect(overdue).toEqual(["legacy"]);
    expect(aging.overdueAmount).toBe(100);
  });

  it("does not count a debt due today as overdue", () => {
    const today = new Date(Date.UTC(2026, 8, 18));
    expect(isOverdue(today, NOW)).toBe(false);
    expect(isOverdue(new Date(Date.UTC(2026, 8, 17)), NOW)).toBe(true);
  });

  it("stays exact to the cent", () => {
    const aging = ageCustomerDebt(
      0.3,
      [sale("a", 1, 0.1), sale("b", 2, 0.1), sale("c", 3, 0.1)],
      daysAgo(10),
      NOW
    );
    expect(aging.entries).toHaveLength(3);
    expect(aging.buckets.current).toBe(0.3);
  });
});

describe("bucketForAge", () => {
  it("puts the boundaries in the younger bucket", () => {
    expect(bucketForAge(30)).toBe("current");
    expect(bucketForAge(31)).toBe("days31to60");
    expect(bucketForAge(90)).toBe("days61to90");
    expect(bucketForAge(91)).toBe("over90");
  });
});

describe("toInternationalPhone", () => {
  it("prefixes local numbers with the country code", () => {
    expect(toInternationalPhone("0551 23 45 67")).toBe("213551234567");
  });
  it("keeps international numbers", () => {
    expect(toInternationalPhone("+33 6 12 34 56 78")).toBe("33612345678");
    expect(toInternationalPhone("00213551234567")).toBe("213551234567");
  });
  it("rejects what cannot be a phone number", () => {
    expect(toInternationalPhone("")).toBeNull();
    expect(toInternationalPhone(null)).toBeNull();
    expect(toInternationalPhone("12")).toBeNull();
  });
});

describe("parseDueDateInput", () => {
  it("parses a date input to midnight UTC", () => {
    expect(parseDueDateInput("2026-10-01")?.toISOString()).toBe("2026-10-01T00:00:00.000Z");
  });
  it("rejects malformed and impossible dates", () => {
    expect(parseDueDateInput("01/10/2026")).toBeNull();
    expect(parseDueDateInput("2026-02-30")).toBeNull();
  });
});
