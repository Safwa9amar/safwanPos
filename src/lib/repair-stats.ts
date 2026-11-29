/**
 * Shape of the repairs stats page figures. The figures themselves are computed by blink-server
 * (`GET /pos/repairs/stats`, rules in blink-server `src/lib/pos-repairs.ts`, where the tests live);
 * money is counted when a device is collected, intake when the job was opened.
 */

/** A job ready for this long and still not picked up is flagged. */
export const STALE_PICKUP_DAYS = 7;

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
