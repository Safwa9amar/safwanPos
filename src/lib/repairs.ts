/**
 * Repair job rules shared by the server actions and the screens, kept free of
 * I/O so they can be tested directly.
 */

import { roundMoney, sumMoney } from "./money";
import type { CreditSaleForAging } from "./debt-aging";

/** The workflow, in order. A job normally moves left to right. */
export const REPAIR_STATUSES = [
  "RECEIVED",
  "DIAGNOSING",
  "WAITING_PARTS",
  "IN_REPAIR",
  "READY",
  "COLLECTED",
  "CANCELLED",
] as const;

export type RepairStatus = (typeof REPAIR_STATUSES)[number];

/** Statuses staff can set by hand. Collection goes through `collectRepair`. */
export const SETTABLE_STATUSES: RepairStatus[] = [
  "RECEIVED",
  "DIAGNOSING",
  "WAITING_PARTS",
  "IN_REPAIR",
  "READY",
  "CANCELLED",
];

export function isRepairStatus(value: string): value is RepairStatus {
  return (REPAIR_STATUSES as readonly string[]).includes(value);
}

/** Still in the shop and still being worked on or waiting for pickup. */
export function isOpenStatus(status: string): boolean {
  return status !== "COLLECTED" && status !== "CANCELLED";
}

/** The status the "next step" button moves a job to, if any. */
export function nextStatus(status: string): RepairStatus | null {
  switch (status) {
    case "RECEIVED":
      return "DIAGNOSING";
    case "DIAGNOSING":
    case "WAITING_PARTS":
      return "IN_REPAIR";
    case "IN_REPAIR":
      return "READY";
    default:
      return null;
  }
}

export interface RepairMoneyInput {
  laborCost: number;
  discount: number;
  creditAmount: number;
  parts: { quantity: number; unitCost: number; unitPrice: number }[];
  payments: { kind: "DEPOSIT" | "PAYMENT" | "REFUND"; amount: number }[];
}

export interface RepairTotals {
  /** What the parts are charged at. */
  partsPrice: number;
  /** What the parts cost the shop. */
  partsCost: number;
  /** Labour plus parts, less the discount. Never negative. */
  total: number;
  /** Money actually taken at the counter, net of refunds. */
  paid: number;
  /** Put on the customer's account at collection. */
  credit: number;
  /** Still to settle at the counter. Negative means the shop owes a refund. */
  balanceDue: number;
  /** Total less what the parts cost. Labour is the shop's own time. */
  profit: number;
}

export function computeRepairTotals(input: RepairMoneyInput): RepairTotals {
  const partsPrice = sumMoney(input.parts.map((p) => p.quantity * p.unitPrice));
  const partsCost = sumMoney(input.parts.map((p) => p.quantity * p.unitCost));
  const total = Math.max(
    0,
    roundMoney(input.laborCost + partsPrice - input.discount)
  );
  const paid = sumMoney(
    input.payments.map((p) => (p.kind === "REFUND" ? -p.amount : p.amount))
  );
  const credit = roundMoney(input.creditAmount);
  return {
    partsPrice,
    partsCost,
    total,
    paid,
    credit,
    balanceDue: roundMoney(total - paid - credit),
    profit: roundMoney(total - partsCost),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

export interface WarrantyStatus {
  /** Last day of cover, or null when the job carries no warranty. */
  until: Date | null;
  active: boolean;
}

/** Warranty runs from the day the customer collected the device. */
export function warrantyStatus(
  job: { collectedAt: Date | string | null; warrantyDays: number },
  now: Date = new Date()
): WarrantyStatus {
  if (!job.collectedAt || job.warrantyDays <= 0) return { until: null, active: false };
  const until = new Date(new Date(job.collectedAt).getTime() + job.warrantyDays * DAY_MS);
  return { until, active: now.getTime() <= until.getTime() };
}

/** How a ticket number is printed: `R-0042`. */
export function formatTicket(ticketNumber: number): string {
  return `R-${String(ticketNumber).padStart(4, "0")}`;
}

/**
 * Reads a ticket number out of whatever was typed or scanned: `R-0042`,
 * `r42`, `#42` and `42` all mean ticket 42. Returns null for anything else,
 * so a phone number is never mistaken for a ticket.
 */
export function parseTicketQuery(query: string): number | null {
  const match = /^\s*(?:r-?|#)?0*(\d{1,6})\s*$/i.exec(query);
  if (!match) return null;
  const n = Number(match[1]);
  return n > 0 ? n : null;
}

/**
 * A collected repair left partly on credit, in the shape debt aging expects,
 * so repair debt ages and falls due exactly like a credit sale.
 */
export function repairCreditAsCharge(job: {
  id: string;
  collectedAt: Date | string | null;
  dueDate: Date | string | null;
  creditAmount: number;
  updatedAt: Date | string;
}): CreditSaleForAging | null {
  if (!(job.creditAmount > 0)) return null;
  return {
    id: job.id,
    saleDate: job.collectedAt ?? job.updatedAt,
    dueDate: job.dueDate,
    totalAmount: job.creditAmount,
    discount: 0,
    amountPaid: 0,
  };
}
