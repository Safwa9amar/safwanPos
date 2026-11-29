/**
 * Figures for the repairs stats page, kept free of I/O so they can be tested
 * directly. Money is counted when a device is collected (that is when the
 * bill is fixed); intake is counted when the job was opened.
 */

import { addDays, addMonths, differenceInCalendarDays, format, startOfDay, startOfMonth } from "date-fns";

import { roundMoney, sumMoney } from "./money";
import { REPAIR_STATUSES, computeRepairTotals, isOpenStatus, type RepairMoneyInput } from "./repairs";

const DAY_MS = 24 * 60 * 60 * 1000;

/** A job ready for this long and still not picked up is flagged. */
export const STALE_PICKUP_DAYS = 7;

/** Longer than this, the chart shows one bar per month instead of per day. */
const DAILY_BUCKET_LIMIT_DAYS = 62;

export interface RepairStatsJob extends RepairMoneyInput {
  status: string;
  deviceModel: string;
  warrantyOfId: string | null;
  createdAt: Date;
  readyAt: Date | null;
  collectedAt: Date | null;
}

export interface RepairStatsPayment {
  kind: "DEPOSIT" | "PAYMENT" | "REFUND";
  amount: number;
  method: "CASH" | "CARD" | "CREDIT";
  createdAt: Date;
}

export interface RepairStatsBucket {
  /** `yyyy-MM-dd` for a day, `yyyy-MM` for a month. */
  key: string;
  received: number;
  collected: number;
  revenue: number;
  profit: number;
}

export interface RepairStats {
  /** Jobs opened in the period. */
  received: number;
  /** Devices handed back in the period. */
  collected: number;
  /** Jobs opened in the period that were later cancelled. */
  cancelled: number;
  /** Warranty jobs opened in the period. */
  warrantyReturns: number;
  /** Billed on the jobs collected in the period. */
  revenue: number;
  partsCost: number;
  profit: number;
  averageTicket: number;
  /** Money taken at the counter in the period, net of refunds. */
  cashTaken: number;
  cardTaken: number;
  /** Put on customers' accounts at collection in the period. */
  creditGiven: number;
  /** Median days from drop-off to ready, for jobs collected in the period. */
  medianTurnaroundDays: number | null;
  series: RepairStatsBucket[];
  seriesUnit: "day" | "month";
  topDevices: { model: string; count: number; revenue: number }[];
  /** Right now, whatever the period. */
  openByStatus: { status: string; count: number }[];
  openCount: number;
  /** Still to be settled on open jobs. */
  openBalanceDue: number;
  stalePickups: number;
  oldestOpenDays: number | null;
}

function inRange(date: Date | null, from: Date, to: Date): date is Date {
  return date !== null && date.getTime() >= from.getTime() && date.getTime() <= to.getTime();
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** "iPhone 13 pro " and "iphone 13 Pro" are the same device. */
function deviceKey(model: string): string {
  return model.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Every bucket in the period, so days with nothing still show as zero. */
function emptySeries(from: Date, to: Date): { unit: "day" | "month"; buckets: Map<string, RepairStatsBucket> } {
  const unit = differenceInCalendarDays(to, from) > DAILY_BUCKET_LIMIT_DAYS ? "month" : "day";
  const buckets = new Map<string, RepairStatsBucket>();
  const step = unit === "day" ? (d: Date) => addDays(d, 1) : (d: Date) => addMonths(d, 1);
  let cursor = unit === "day" ? startOfDay(from) : startOfMonth(from);
  while (cursor.getTime() <= to.getTime()) {
    const key = bucketKey(cursor, unit);
    buckets.set(key, { key, received: 0, collected: 0, revenue: 0, profit: 0 });
    cursor = step(cursor);
  }
  return { unit, buckets };
}

function bucketKey(date: Date, unit: "day" | "month"): string {
  return format(date, unit === "day" ? "yyyy-MM-dd" : "yyyy-MM");
}

/**
 * `jobs` must include every job opened or collected in the period, plus every
 * job still open, each with all of its parts and payments. `payments` are the
 * counter takings for the period, whatever job they were for.
 */
export function computeRepairStats(
  jobs: RepairStatsJob[],
  payments: RepairStatsPayment[],
  range: { from: Date; to: Date },
  now: Date = new Date()
): RepairStats {
  const { from, to } = range;
  const { unit, buckets } = emptySeries(from, to);

  const receivedJobs = jobs.filter((j) => inRange(j.createdAt, from, to));
  const collectedJobs = jobs.filter((j) => j.status === "COLLECTED" && inRange(j.collectedAt, from, to));

  for (const job of receivedJobs) {
    const bucket = buckets.get(bucketKey(job.createdAt, unit));
    if (bucket) bucket.received += 1;
  }

  const devices = new Map<string, { model: string; count: number; revenue: number }>();
  for (const job of receivedJobs) {
    const key = deviceKey(job.deviceModel);
    if (!key) continue;
    const entry = devices.get(key) ?? { model: job.deviceModel.trim(), count: 0, revenue: 0 };
    entry.count += 1;
    devices.set(key, entry);
  }

  const collectedTotals = collectedJobs.map((job) => {
    const totals = computeRepairTotals(job);
    const bucket = buckets.get(bucketKey(job.collectedAt!, unit));
    if (bucket) {
      bucket.collected += 1;
      bucket.revenue = roundMoney(bucket.revenue + totals.total);
      bucket.profit = roundMoney(bucket.profit + totals.profit);
    }
    const device = devices.get(deviceKey(job.deviceModel));
    if (device) device.revenue = roundMoney(device.revenue + totals.total);
    return totals;
  });

  const revenue = sumMoney(collectedTotals.map((t) => t.total));

  const turnarounds = collectedJobs
    .map((j) => ((j.readyAt ?? j.collectedAt)!.getTime() - j.createdAt.getTime()) / DAY_MS)
    .filter((days) => days >= 0);
  const medianDays = median(turnarounds);

  const counterTotal = (method: RepairStatsPayment["method"]) =>
    sumMoney(
      payments
        .filter((p) => p.method === method && inRange(p.createdAt, from, to))
        .map((p) => (p.kind === "REFUND" ? -p.amount : p.amount))
    );

  const openJobs = jobs.filter((j) => isOpenStatus(j.status));
  const openCounts = new Map<string, number>();
  for (const job of openJobs) openCounts.set(job.status, (openCounts.get(job.status) ?? 0) + 1);

  const oldestOpen = openJobs.reduce<Date | null>(
    (oldest, j) => (oldest === null || j.createdAt < oldest ? j.createdAt : oldest),
    null
  );

  return {
    received: receivedJobs.length,
    collected: collectedJobs.length,
    cancelled: receivedJobs.filter((j) => j.status === "CANCELLED").length,
    warrantyReturns: receivedJobs.filter((j) => j.warrantyOfId !== null).length,
    revenue,
    partsCost: sumMoney(collectedTotals.map((t) => t.partsCost)),
    profit: sumMoney(collectedTotals.map((t) => t.profit)),
    averageTicket: collectedJobs.length ? roundMoney(revenue / collectedJobs.length) : 0,
    cashTaken: counterTotal("CASH"),
    cardTaken: counterTotal("CARD"),
    creditGiven: sumMoney(collectedJobs.map((j) => j.creditAmount)),
    medianTurnaroundDays: medianDays === null ? null : Math.round(medianDays * 10) / 10,
    series: [...buckets.values()],
    seriesUnit: unit,
    topDevices: [...devices.values()]
      .sort((a, b) => b.count - a.count || b.revenue - a.revenue)
      .slice(0, 5),
    openByStatus: REPAIR_STATUSES.filter((s) => openCounts.has(s)).map((status) => ({
      status,
      count: openCounts.get(status)!,
    })),
    openCount: openJobs.length,
    // A deposit ahead of the charges so far is not money the customer owes back.
    openBalanceDue: sumMoney(openJobs.map((j) => Math.max(0, computeRepairTotals(j).balanceDue))),
    stalePickups: openJobs.filter(
      (j) => j.status === "READY" && j.readyAt && (now.getTime() - j.readyAt.getTime()) / DAY_MS > STALE_PICKUP_DAYS
    ).length,
    oldestOpenDays: oldestOpen ? differenceInCalendarDays(now, oldestOpen) : null,
  };
}
