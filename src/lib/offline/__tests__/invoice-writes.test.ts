import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { PosLocalDb, setMeta } from "@/lib/offline/db";
import { undoRefused } from "@/lib/offline/effects";
import { issueText } from "@/lib/sync-issue-text";
import { createInvoiceLocal, updateInvoiceLocal } from "@/lib/offline/invoice-writes";
import { pendingInvoiceIds } from "@/lib/offline/invoice-status";
import { pendingOps } from "@/lib/offline/outbox";

let n = 0;
let db: PosLocalDb;
const at = new Date("2026-12-09T10:00:00.000Z");
const buyer = { name: " Karim ", address: "Rue 1", phone: null, nif: "123", nis: null, rc: "", ai: null };
const base = { saleId: "s1", customerId: null, customer: buyer, paymentMode: "cash" as const, stamp: 1.19, totals: { ht: 100, vat: 19, vat_rate: 19, ttc: 119 }, note: "" };

beforeEach(async () => {
  db = new PosLocalDb(`invoice-writes-${++n}`);
  await setMeta(db, "device", { id: "d", code: 2, name: "Till", retired: false });
});

describe("createInvoiceLocal", () => {
  it("numbers per till and year, queues the exact payload and shows the row", async () => {
    const r = await createInvoiceLocal(db, base, { staffId: "st" }, () => at);
    expect(r.success).toBe(true);
    const [op] = await pendingOps(db);
    expect(op).toMatchObject({ kind: "invoice.create", staffId: "st" });
    const p = op.payload as Record<string, unknown>;
    expect(Object.keys(p).sort()).toEqual(["customer", "customer_id", "invoice_id", "issued_at", "note", "number", "payment_mode", "sale_id", "stamp", "totals"]);
    expect(p).toMatchObject({ number: "FA26-2-00001", sale_id: "s1", customer_id: null, issued_at: "2026-12-09T10:00:00.000Z", stamp: 1.19, note: null });
    expect(p.customer).toEqual({ name: "Karim", address: "Rue 1", phone: null, nif: "123", nis: null, rc: null, ai: null });
    expect(await db.invoices.get(p.invoice_id as string)).toMatchObject({ number: "FA26-2-00001", sale_id: "s1" });
  });
  it("one invoice per sale; the counter moves on for the next sale", async () => {
    await createInvoiceLocal(db, base, { staffId: null }, () => at);
    expect(await createInvoiceLocal(db, base, { staffId: null }, () => at)).toEqual({ success: false, code: "sale_already_invoiced" });
    const r = await createInvoiceLocal(db, { ...base, saleId: "s2" }, { staffId: null }, () => at);
    expect(r.success && r.invoice.number).toBe("FA26-2-00002");
  });
  it("restarts at 1 in a new year, uses the shop prefix, and refuses cancelled sales and a nameless buyer", async () => {
    await createInvoiceLocal(db, base, { staffId: null }, () => at);
    const next = await createInvoiceLocal(db, { ...base, saleId: "s9" }, { staffId: null }, () => new Date("2027-01-02T10:00:00.000Z"));
    expect(next.success && next.invoice.number).toBe("FA27-2-00001");
    expect(await createInvoiceLocal(db, { ...base, saleId: "s3", saleCancelled: true }, { staffId: null }, () => at)).toEqual({ success: false, code: "sale_cancelled" });
    expect(await createInvoiceLocal(db, { ...base, saleId: "s4", customer: { ...buyer, name: " " } }, { staffId: null }, () => at)).toEqual({ success: false, code: "invalid_name" });
  });
  it("never reuses a number after the server refused the invoice, and removes the local row", async () => {
    const r = await createInvoiceLocal(db, base, { staffId: null }, () => at);
    if (!r.success) throw new Error("no invoice");
    const [op] = await pendingOps(db);
    await undoRefused(db, [{ ...op, status: "rejected", code: "sale_not_found", error: "x" }]);
    expect(await db.invoices.count()).toBe(0);
    const again = await createInvoiceLocal(db, base, { staffId: null }, () => at);
    expect(again.success && again.invoice.number).toBe("FA26-2-00002");
  });
  it("needs a registered till", async () => {
    await db.meta.delete("device");
    expect(await createInvoiceLocal(db, base, { staffId: null }, () => at)).toEqual({ success: false, code: "till_not_registered" });
  });
});

describe("updateInvoiceLocal", () => {
  it("sends the whole buyer snapshot and only the changed fields, and undoes", async () => {
    const r = await createInvoiceLocal(db, base, { staffId: null }, () => at);
    if (!r.success) throw new Error("no invoice");
    const edited = { ...r.invoice.customer, address: "Rue 2" };
    expect((await updateInvoiceLocal(db, r.invoice.id, { customer: edited, note: "" }, { staffId: null }, () => at)).success).toBe(true);
    const ops = await pendingOps(db);
    const update = ops.find((o) => o.kind === "invoice.update")!;
    expect(update.payload).toEqual({ invoice_id: r.invoice.id, customer: edited });
    expect((await db.invoices.get(r.invoice.id))!.customer.address).toBe("Rue 2");
    expect(await pendingInvoiceIds(db)).toEqual(new Set([r.invoice.id]));
    await undoRefused(db, [{ ...update, status: "rejected", code: "invoice_not_found", error: "x" }]);
    expect((await db.invoices.get(r.invoice.id))!.customer.address).toBe("Rue 1");
  });
  it("no change queues nothing; unknown invoice fails", async () => {
    const r = await createInvoiceLocal(db, base, { staffId: null }, () => at);
    if (!r.success) throw new Error("no invoice");
    await updateInvoiceLocal(db, r.invoice.id, { paymentMode: "cash" }, { staffId: null }, () => at);
    expect((await pendingOps(db)).filter((o) => o.kind === "invoice.update")).toHaveLength(0);
    expect(await updateInvoiceLocal(db, "nope", { note: "x" }, { staffId: null }, () => at)).toEqual({ success: false, code: "invoice_not_found" });
  });
});

describe("refusal wording", () => {
  it("words a refused invoice.create", () => {
    const text = issueText({ kind: "operation_refused", details: { op_kind: "invoice.create", code: "sale_already_invoiced" } });
    expect(text.lines[0].vars).toMatchObject({ what: "sync.review.op.invoice.create", reason: "sync.review.reason.sale_already_invoiced" });
  });
});
