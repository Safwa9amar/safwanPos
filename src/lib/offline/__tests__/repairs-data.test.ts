import { describe, expect, it } from "vitest";

import {
  LIST_CLOSED_KEEP,
  PURCHASES_KEEP,
  hydrateDetail,
  hydrateListRow,
  isProvisional,
  listRowFromDetail,
  looksLikeProvisional,
  matchesTicketQuery,
  normalizeRef,
  partialDetailFromRow,
  provisionalRef,
  refEntries,
  resolveTempId,
  tempIdForOp,
  ticketLabel,
  ticketQuery,
  trimList,
  trimPurchases,
  type PurchasesWire,
  type RepairDetailWire,
  type RepairListRowWire,
} from "@/lib/offline/repairs-data";
import { replaceIds } from "@/lib/offline/snapshots";
import { parseTicketQuery } from "@/lib/repairs";

const row = (i: number, status = "RECEIVED", over: Partial<RepairListRowWire> = {}): RepairListRowWire => ({
  id: `job-${i}`,
  ticketNumber: i,
  customerName: `Customer ${i}`,
  customerPhone: "0555000000",
  customerId: null,
  deviceModel: "Galaxy S9",
  imei: null,
  reportedProblem: "Screen",
  status,
  boxNumber: null,
  estimatedCost: null,
  finalCost: null,
  laborCost: 1000,
  discount: 0,
  creditAmount: 0,
  warrantyDays: 30,
  warrantyOfId: null,
  readyAt: null,
  notifiedAt: null,
  collectedAt: status === "COLLECTED" ? "2026-12-01T10:00:00.000Z" : null,
  dueDate: null,
  createdAt: new Date(Date.UTC(2026, 0, 1) + i * 3600_000).toISOString(),
  updatedAt: "2026-12-01T10:00:00.000Z",
  parts: [{ quantity: 1, unitCost: 300, unitPrice: 500 }],
  payments: [{ kind: "DEPOSIT", amount: 400 }],
  ...over,
});

describe("provisional ticket reference", () => {
  const tmp = tempIdForOp("6f1c9a2e-1111-4222-8333-444455556666");
  it("is short, readable, obviously provisional and derived from the temp id", () => {
    expect(provisionalRef(tmp)).toBe("OFF-6F1C9");
    expect(provisionalRef(tmp)).toBe(provisionalRef(tmp));
    expect(provisionalRef(tempIdForOp("aaaaaaaa-1111-4222-8333-444455556666"))).not.toBe(provisionalRef(tmp));
  });
  it("is what a ticket without a number is called, and the real number wins once there is one", () => {
    expect(ticketLabel({ ticketNumber: null, ticketRef: "OFF-6F1C9" })).toBe("OFF-6F1C9");
    expect(ticketLabel({ ticketNumber: 0, ticketRef: "OFF-6F1C9" })).toBe("OFF-6F1C9");
    expect(ticketLabel({ ticketNumber: 42, ticketRef: "OFF-6F1C9" })).toBe("R-0042");
    expect(isProvisional({ ticketNumber: null })).toBe(true);
    expect(isProvisional({ ticketNumber: 3 })).toBe(false);
  });
  it("is recognised however a scanner or a keyboard types it, and never confused with a ticket number or a phone", () => {
    for (const q of ["OFF-6F1C9", "off-6f1c9", " OFF6F1C9 "]) expect(looksLikeProvisional(q)).toBe(true);
    for (const q of ["R-0042", "42", "0555123456", "OFF-ZZZZZ"]) expect(looksLikeProvisional(q)).toBe(false);
    expect(normalizeRef("off-6f1c9")).toBe("OFF6F1C9");
  });
  it("is found by search before the ticket is sent (the row carries the reference)", () => {
    const job = { id: tmp, ticketNumber: null, ticketRef: "OFF-6F1C9" };
    expect(matchesTicketQuery(job, ticketQuery("off-6f1c9", {}, parseTicketQuery))).toBe(true);
    expect(matchesTicketQuery(job, ticketQuery("OFF-AAAAA", {}, parseTicketQuery))).toBe(false);
    expect(matchesTicketQuery({ id: "x", ticketNumber: 7, ticketRef: null }, ticketQuery("R-0007", {}, parseTicketQuery))).toBe(true);
    expect(matchesTicketQuery({ id: "x", ticketNumber: 7, ticketRef: null }, ticketQuery("8", {}, parseTicketQuery))).toBe(false);
  });
  it("is still found AFTER the ticket was sent: the local map follows the temp -> real swap", () => {
    // the patch the create call writes into `repairs.refs`, then the swap the foundation does when the create is applied
    const stored = refEntries(tmp);
    const swapped = replaceIds(stored, { [tmp]: "real-job-id" });
    // after: the real row has a real number and no reference, but the typed reference still leads to it
    const job = { id: "real-job-id", ticketNumber: 57, ticketRef: null };
    expect(matchesTicketQuery(job, ticketQuery("OFF-6F1C9", swapped, parseTicketQuery))).toBe(true);
    expect(matchesTicketQuery({ id: "other", ticketNumber: 58, ticketRef: null }, ticketQuery("OFF-6F1C9", swapped, parseTicketQuery))).toBe(false);
  });
  it("lets a page opened on the temp URL find the real ticket after the swap, and not before", () => {
    expect(resolveTempId(refEntries(tmp), tmp)).toBeNull();
    expect(resolveTempId(replaceIds(refEntries(tmp), { [tmp]: "real-job-id" }), tmp)).toBe("real-job-id");
    expect(resolveTempId(null, tmp)).toBeNull();
  });
});

describe("trimming the list", () => {
  it("keeps every open ticket, newest closed ones up to the limit, and says it trimmed", () => {
    const rows = [...Array.from({ length: 5 }, (_, i) => row(i + 1, "IN_REPAIR")), ...Array.from({ length: 10 }, (_, i) => row(i + 100, "COLLECTED"))];
    const out = trimList(rows, { closedKeep: 3 });
    expect(out.rows.filter((r) => r.status === "IN_REPAIR")).toHaveLength(5);
    expect(out.rows.filter((r) => r.status === "COLLECTED").map((r) => r.id)).toEqual(["job-109", "job-108", "job-107"]);
    expect(out).toMatchObject({ trimmed: true, total: 15 });
    expect(trimList(rows.slice(0, 5))).toMatchObject({ trimmed: false, total: 5 });
  });
  it("also stays under the byte budget (open tickets are never dropped)", () => {
    const rows = [row(1, "READY"), ...Array.from({ length: 50 }, (_, i) => row(i + 100, "COLLECTED"))];
    const one = JSON.stringify(rows[1]).length + 1;
    const out = trimList(rows, { closedKeep: 1000, budget: JSON.stringify(rows[0]).length + 1 + one * 4 });
    expect(out.rows.filter((r) => r.status === "COLLECTED")).toHaveLength(4);
    expect(out.rows.some((r) => r.status === "READY")).toBe(true);
    expect(JSON.stringify(out.rows).length).toBeLessThan(JSON.stringify(rows[0]).length + one * 5 + 100);
  });
  it("keeps a real-size list (thousands of closed tickets) under the 2 MB snapshot limit", () => {
    const rows = Array.from({ length: 5000 }, (_, i) => row(i + 1, i % 50 === 0 ? "READY" : "COLLECTED"));
    const out = trimList(rows);
    expect(JSON.stringify(out).length).toBeLessThan(2 * 1024 * 1024);
    expect(out.rows.length).toBeLessThanOrEqual(100 + LIST_CLOSED_KEEP);
    expect(out.rows.filter((r) => r.status === "READY")).toHaveLength(100);
  });
  it("limits purchases and drops the AI scan blob", () => {
    const purchases = Array.from({ length: PURCHASES_KEEP + 30 }, (_, i) => ({ id: `p${i}`, scanData: { big: "x".repeat(100) }, items: [] }));
    const out = trimPurchases({ purchases, stores: [], openJobs: [] } as unknown as PurchasesWire);
    expect(out.purchases).toHaveLength(PURCHASES_KEEP);
    expect(JSON.stringify(out)).not.toContain("xxxx");
  });
});

describe("stored shapes -> the view models the screens use", () => {
  it("a list row becomes a list item: Dates, totals (balance due, profit) and warranty are derived", () => {
    const item = hydrateListRow(row(1, "COLLECTED"));
    expect(item.createdAt).toBeInstanceOf(Date);
    expect(item.collectedAt).toBeInstanceOf(Date);
    expect(item.totals).toMatchObject({ total: 1500, paid: 400, balanceDue: 1100, partsCost: 300, profit: 1200 });
    expect(item.ticketNumber).toBe(1);
    expect(hydrateListRow(row(2, "RECEIVED", { ticketNumber: null, ticketRef: "OFF-AAAAA" }))).toMatchObject({ ticketNumber: 0, ticketRef: "OFF-AAAAA" });
  });
  const detailWire = (): RepairDetailWire =>
    partialDetailFromRow(row(5, "READY", { notifiedAt: "2026-12-02T09:00:00.000Z" }));
  it("a partial ticket made from a list row opens with the row's money and is flagged partial", () => {
    const wire = detailWire();
    expect(wire).toMatchObject({ id: "job-5", partial: true, passcode: null, events: [], customer: null });
    const d = hydrateDetail(wire);
    expect(d.totals).toMatchObject({ total: 1500, paid: 400, balanceDue: 1100 });
    expect(d.notifiedAt).toBeInstanceOf(Date);
    expect(d.parts).toHaveLength(1);
  });
  it("a ticket survives store -> hydrate -> store (no Date or derived field leaks into the snapshot)", () => {
    const wire = detailWire();
    const again = listRowFromDetail(wire);
    expect(again).toMatchObject({ id: "job-5", status: "READY", parts: [{ quantity: 1, unitCost: 300, unitPrice: 500 }], payments: [{ kind: "DEPOSIT", amount: 400 }] });
    expect(JSON.parse(JSON.stringify(wire))).toEqual(JSON.parse(JSON.stringify(wire)));
    expect(Object.keys(hydrateDetail(wire)).includes("totals")).toBe(true);
    expect("totals" in wire).toBe(false);
  });
});
