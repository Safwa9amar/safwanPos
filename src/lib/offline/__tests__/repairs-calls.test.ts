import { describe, expect, it } from "vitest";

import { opRef } from "@/lib/offline/api-call";
import {
  addPartCall,
  assignItemCall,
  canAssignItem,
  collectCall,
  collectPlan,
  createPurchaseCall,
  createTicketCall,
  deleteCall,
  deletePurchaseCall,
  deleteVerdict,
  depositCall,
  editBody,
  editCall,
  editVerdict,
  findPendingStore,
  intakeBody,
  intakeProblem,
  noteCall,
  notifiedCall,
  offlineCollectAllowed,
  opIdOfOwnTmpi,
  opIdOfTmpi,
  partProblem,
  partRemoval,
  problemText,
  depositProblem,
  editProblem,
  imageTooBigToQueue,
  phoneIsMatchable,
  purchaseDeleteVerdict,
  purchaseProblem,
  purchaseTotal,
  removePartCall,
  statusCall,
  ticketRef,
  tmpiId,
  toQueueInput,
  warrantyCall,
  type CallCtx,
  type IntakeValues,
  type RepairCall,
} from "@/lib/offline/repairs-calls";
import { hydrateDetail, provisionalRef, refFromText, repairItemKey, repairStatsKey, statsPeriod, tempIdForOp, toListRowWire, type PurchasesWire, type RepairDetailWire, type RepairListData } from "@/lib/offline/repairs-data";
import { applyPatchesTo } from "@/lib/offline/snapshots";

const ctx: CallCtx = { now: new Date("2026-12-06T10:00:00.000Z"), staffName: "Samir" };
const OP = "6f1c9a2e-1111-4222-8333-444455556666";
const OP2 = "7a2d0b3f-1111-4222-8333-444455556666";

const job = (over: Partial<RepairDetailWire> = {}): RepairDetailWire => ({
  id: "job-1",
  ticketNumber: 12,
  ticketRef: null,
  customerName: "Ahmed",
  customerPhone: "0555123456",
  customerId: "cus-1",
  deviceModel: "Galaxy S9",
  imei: null,
  reportedProblem: "Screen",
  notes: null,
  status: "IN_REPAIR",
  estimatedCost: null,
  finalCost: null,
  boxNumber: null,
  deviceCondition: null,
  accessories: null,
  laborCost: 1000,
  discount: 0,
  readyAt: null,
  notifiedAt: null,
  collectedAt: null,
  creditAmount: 0,
  dueDate: null,
  warrantyDays: 30,
  warrantyOfId: null,
  paidAmount: 400,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  passcode: "1234",
  customer: { id: "cus-1", name: "Ahmed", phone: "0555123456", balance: 0, creditLimit: 5000 },
  events: [{ id: "e1", jobId: "job-1", status: "RECEIVED", note: null, createdAt: "2026-12-01T10:00:00.000Z", by: null }],
  parts: [{ id: "part-1", jobId: "job-1", description: "Screen", quantity: 1, unitCost: 300, unitPrice: 500, productId: "prod-1", purchaseItemId: null, createdAt: "2026-12-01T10:00:00.000Z", purchaseItem: null }],
  payments: [{ id: "pay-1", jobId: "job-1", kind: "DEPOSIT", amount: 400, method: "CASH", createdAt: "2026-12-01T10:00:00.000Z", cashier: null }],
  warrantyOf: null,
  warrantyReturns: [],
  ...over,
});

const listData = (j: RepairDetailWire = job()): RepairListData => ({
  rows: [{ id: j.id, ticketNumber: j.ticketNumber, ticketRef: j.ticketRef, customerName: j.customerName, customerPhone: j.customerPhone, customerId: j.customerId, deviceModel: j.deviceModel, imei: null, reportedProblem: j.reportedProblem, status: j.status, boxNumber: null, estimatedCost: null, finalCost: null, laborCost: j.laborCost, discount: j.discount, creditAmount: 0, warrantyDays: 30, warrantyOfId: null, readyAt: null, notifiedAt: null, collectedAt: null, dueDate: null, createdAt: j.createdAt, updatedAt: j.updatedAt, parts: j.parts.map((p) => ({ quantity: p.quantity, unitCost: p.unitCost, unitPrice: p.unitPrice })), payments: j.payments.map((p) => ({ kind: p.kind, amount: p.amount })) }],
  trimmed: false,
  total: 1,
});

/** What the pages would show: the stored snapshot with this call's patches on top. */
const viewList = (c: RepairCall, base = listData()) => applyPatchesTo(base, "repairs.list", c.optimistic);
const viewItem = (c: RepairCall, id: string, base: RepairDetailWire) => applyPatchesTo(base, repairItemKey(id), c.optimistic);

describe("ids and references to a ticket made offline", () => {
  it("a real ticket is named by its id; a ticket made offline by the result of the operation that creates it", () => {
    expect(ticketRef("job-1")).toBe("job-1");
    expect(ticketRef(tempIdForOp(OP))).toBe(opRef(OP, "job_id"));
    expect(ticketRef(tempIdForOp(OP))).toBe(`{{op:${OP}:job_id}}`);
  });
  it("lines made offline carry their operation's id, in a prefix the temp-id swap never touches", () => {
    const id = tmpiId(OP);
    expect(id.startsWith("tmp_")).toBe(false);
    expect(opIdOfTmpi(id)).toBe(OP);
    expect(opIdOfTmpi(tmpiId(OP, "_i2"))).toBe(OP);
    expect(opIdOfTmpi("part-1")).toBeNull();
  });
});

describe("create a ticket", () => {
  const v: IntakeValues = { customerId: "cus-1", deviceModel: " Galaxy S9 ", imei: "", reportedProblem: "Screen", warrantyDays: 30, deposit: 400, depositMethod: "CASH", laborCost: 1000, boxNumber: 3 };
  const customer = { id: "cus-1", name: "Ahmed", phone: "0555123456", balance: 0, creditLimit: 5000 };

  it("posts the same body as the createRepairJob action", () => {
    expect(intakeBody(v)).toMatchObject({ customer_id: "cus-1", device_model: "Galaxy S9", imei: null, reported_problem: "Screen", labor_cost: 1000, box_number: 3, warranty_days: 30, deposit: 400, deposit_method: "cash" });
    expect(intakeBody({ ...v, customerId: undefined, customerName: "Sara", customerPhone: "0666" })).toMatchObject({ customer_name: "Sara", customer_phone: "0666" });
    expect(intakeBody({ ...v, customerId: undefined, customerName: "Sara", customerPhone: "0666" })).not.toHaveProperty("customer_id");
  });
  it("refuses an intake the server would refuse", () => {
    expect(intakeProblem(v)).toBeNull();
    expect(intakeProblem({ ...v, deviceModel: "  " })).toBe("repairs.offline.err.device");
    expect(intakeProblem({ ...v, reportedProblem: "" })).toBe("repairs.offline.err.problem");
    expect(intakeProblem({ ...v, customerId: undefined, customerName: "Sara" })).toBe("repairs.offline.err.customer");
  });
  it("makes a provisional ticket: temp id from the op id, reference, list row, seeded ticket, deposit, history, tempIds", () => {
    const c = createTicketCall(v, customer, OP, ctx);
    expect(c.tempId).toBe(`tmp_${OP}`);
    expect(c).toMatchObject({ method: "POST", path: "/pos/repairs", opId: OP, tempIds: { [`tmp_${OP}`]: "job_id" }, invalidates: ["repairs.list", "repairs.purchases", "repairs.stats", `repairs.item.tmp_${OP}`] });
    expect(c.label).toEqual({ key: "repairs.sync.create", params: { name: "Ahmed", device: "Galaxy S9" } });
    expect(c.seed).toMatchObject({ id: c.tempId, ticketNumber: null, ticketRef: provisionalRef(c.tempId), status: "RECEIVED", customerName: "Ahmed", paidAmount: 400 });
    expect(c.seed.payments).toMatchObject([{ kind: "DEPOSIT", amount: 400, method: "CASH", cashier: { name: "Samir" } }]);
    expect(c.seed.events).toMatchObject([{ status: "RECEIVED", by: { name: "Samir" } }]);
    const list = viewList(c);
    expect(list.rows[0]).toMatchObject({ id: c.tempId, ticketNumber: null, ticketRef: provisionalRef(c.tempId), status: "RECEIVED", customerName: "Ahmed" });
    expect(list.rows).toHaveLength(2);
    expect(list.total).toBe(2);
    // the ticket page of the new ticket shows the provisional reference and the deposit
    const d = hydrateDetail(c.seed);
    expect(d.totals).toMatchObject({ total: 1000, paid: 400, balanceDue: 600 });
  });
  it("a typed new customer goes by name and phone; a ticket without deposit has no payment line", () => {
    const c = createTicketCall({ ...v, customerId: undefined, customerName: "Sara", customerPhone: "0666", deposit: 0 }, null, OP, ctx);
    expect(c.seed).toMatchObject({ customerName: "Sara", customerPhone: "0666", customerId: null, customer: null, payments: [] });
  });
  it("is queued as an input for queueApiCall with the op id, so follow-ups can name it", () => {
    const c = createTicketCall(v, customer, OP, ctx);
    expect(toQueueInput(c)).toMatchObject({ method: "POST", path: "/pos/repairs", opId: OP, minRole: "admin_repair", tempIds: { [c.tempId]: "job_id" } });
  });
});

describe("edit", () => {
  const vals = { deviceModel: "Galaxy S10", imei: "", reportedProblem: "Battery", estimatedCost: 2000, laborCost: 1500, discount: 100, boxNumber: null, warrantyDays: 60, notes: "call back" };
  it("sends every field and patches the ticket and the list row", () => {
    expect(editBody(vals)).toEqual({ device_model: "Galaxy S10", imei: null, reported_problem: "Battery", device_condition: null, accessories: null, passcode: null, notes: "call back", estimated_cost: 2000, labor_cost: 1500, discount: 100, box_number: null, warranty_days: 60 });
    const c = editCall(job(), vals, OP, ctx);
    expect(c).toMatchObject({ method: "PATCH", path: "/pos/repairs/job-1", label: { key: "repairs.sync.edit" } });
    expect(viewItem(c, "job-1", job())).toMatchObject({ deviceModel: "Galaxy S10", laborCost: 1500, discount: 100, notes: "call back", warrantyDays: 60 });
    expect(viewList(c).rows[0]).toMatchObject({ deviceModel: "Galaxy S10", laborCost: 1500 });
    expect(viewList(c).rows[0]).not.toHaveProperty("notes");
  });
  it("refuses what the server refuses (charges of a collected job) and what needs the full ticket", () => {
    expect(editVerdict(job({ status: "COLLECTED" }), { ...vals, laborCost: 999 })).toBe("charges_closed");
    expect(editVerdict(job({ status: "COLLECTED", laborCost: 1500, discount: 100 }), vals)).toBe("ok");
    expect(editVerdict(job({ partial: true }), vals)).toBe("partial");
    expect(editVerdict(job(), vals)).toBe("ok");
  });
  it("on a ticket made offline it names the ticket through the creating operation", () => {
    const tmp = tempIdForOp(OP);
    expect(editCall(job({ id: tmp, ticketNumber: null, ticketRef: provisionalRef(tmp) }), vals, OP2, ctx).path).toBe(`/pos/repairs/{{op:${OP}:job_id}}`);
  });
});

describe("status, note, notified", () => {
  it("status: patches status, the first ready time, a history line; closing leaves the purchases' open-ticket list", () => {
    const c = statusCall(job(), "READY", " call me ", OP, ctx);
    expect(c).toMatchObject({ method: "POST", path: "/pos/repairs/job-1/status", body: { status: "READY", note: "call me" }, label: { key: "repairs.sync.status.READY", params: { name: "Ahmed", ticket: "R-0012" } } });
    const item = viewItem(c, "job-1", job());
    expect(item).toMatchObject({ status: "READY", readyAt: ctx.now.toISOString() });
    expect(item.events[0]).toMatchObject({ status: "READY", note: "call me", by: { name: "Samir" } });
    expect(viewList(c).rows[0]).toMatchObject({ status: "READY", readyAt: ctx.now.toISOString() });
    const purchases = applyPatchesTo({ purchases: [], stores: [], openJobs: [{ id: "job-1" }, { id: "job-2" }] }, "repairs.purchases", statusCall(job(), "CANCELLED", undefined, OP, ctx).optimistic);
    expect(purchases.openJobs).toEqual([{ id: "job-2" }]);
    expect(statusCall(job(), "DIAGNOSING", undefined, OP, ctx).optimistic.some((p) => p.key === "repairs.purchases")).toBe(false);
  });
  it("note: a history line with the ticket's current status, trimmed to 190", () => {
    const c = noteCall(job(), `  ${"x".repeat(300)} `, OP, ctx);
    expect((c.body as { note: string }).note).toHaveLength(190);
    expect(viewItem(c, "job-1", job()).events[0]).toMatchObject({ status: "IN_REPAIR", by: { name: "Samir" } });
    expect(c.path).toBe("/pos/repairs/job-1/events");
  });
  it("notified: records only (no body), sets the time and a history line", () => {
    const c = notifiedCall(job({ status: "READY" }), OP, ctx);
    expect(c).toMatchObject({ method: "POST", path: "/pos/repairs/job-1/notified" });
    expect(c.body).toBeUndefined();
    expect(viewItem(c, "job-1", job())).toMatchObject({ notifiedAt: ctx.now.toISOString() });
    expect(viewList(c).rows[0].notifiedAt).toBe(ctx.now.toISOString());
  });
});

describe("parts", () => {
  it("inventory part: body, line without id, list row keeps its parts in step, totals follow", () => {
    const c = addPartCall(job(), { source: "inventory", productId: "prod-2", description: "Battery", quantity: 2, unitPrice: 700, unitCost: 400 }, OP, ctx);
    expect(c).toMatchObject({ method: "POST", path: "/pos/repairs/job-1/parts", body: { source: "inventory", product_id: "prod-2", quantity: 2, unit_price: 700 }, label: { key: "repairs.sync.part_add", params: { part: "Battery", qty: 2 } } });
    const item = viewItem(c, "job-1", job());
    expect(item.parts.map((p) => p.id)).toEqual(["part-1", tmpiId(OP)]);
    expect(hydrateDetail(item).totals.partsPrice).toBe(1900);
    expect(viewList(c).rows[0].parts).toHaveLength(2);
  });
  it("manual part: body carries description and cost", () => {
    const c = addPartCall(job(), { source: "manual", description: "Glue", quantity: 1, unitCost: 50, unitPrice: 100 }, OP, ctx);
    expect(c.body).toEqual({ source: "manual", description: "Glue", quantity: 1, unit_cost: 50, unit_price: 100 });
    expect(viewItem(c, "job-1", job()).parts[1]).toMatchObject({ productId: null, description: "Glue" });
  });
  it("remove a part the server knows: DELETE by its id, patches both snapshots", () => {
    const c = removePartCall(job(), "part-1", OP);
    expect(c).toMatchObject({ method: "DELETE", path: "/pos/repairs/parts/part-1", label: { key: "repairs.sync.part_remove", params: { part: "Screen" } } });
    expect(viewItem(c, "job-1", job()).parts).toEqual([]);
    expect(viewList(c).rows[0].parts).toEqual([]);
  });
  it("a part added offline can only be taken back by cancelling its operation, and only while it waits", () => {
    const id = tmpiId(OP);
    expect(partRemoval("part-1", new Set(), false)).toBe("queue");
    expect(partRemoval(id, new Set([OP]), false)).toBe("cancel");
    expect(partRemoval(id, new Set(), false)).toBe("wait");
    expect(partRemoval("part-1", new Set(), true)).toBe("unavailable");
  });
});

describe("deposit", () => {
  it("records a payment and shows it at once", () => {
    const c = depositCall(job(), 250, "CARD", OP, ctx);
    expect(c).toMatchObject({ method: "POST", path: "/pos/repairs/job-1/payments", body: { amount: 250, method: "card" }, label: { key: "repairs.sync.deposit", params: { amount: 250 } } });
    const item = viewItem(c, "job-1", job());
    expect(item.payments[1]).toMatchObject({ kind: "DEPOSIT", amount: 250, method: "CARD", cashier: { name: "Samir" } });
    expect(hydrateDetail(item).totals.paid).toBe(650);
    expect(viewList(c).rows[0].payments).toHaveLength(2);
  });
});

describe("collect: only a bill settled now can be handed over offline", () => {
  const unpaid = job({ payments: [], paidAmount: 0 }); // total 1500, nothing paid
  it("plans the amounts like the server: paid now never above what is owed, the rest is credit, a deposit above the bill is a refund", () => {
    expect(collectPlan(unpaid, 1500)).toMatchObject({ total: 1500, owing: 1500, paidNow: 1500, credit: 0, refund: 0 });
    expect(collectPlan(unpaid, 9999)).toMatchObject({ paidNow: 1500, credit: 0 });
    expect(collectPlan(unpaid, 1000)).toMatchObject({ paidNow: 1000, credit: 500 });
    expect(collectPlan(unpaid, 0)).toMatchObject({ paidNow: 0, credit: 1500 });
    expect(collectPlan(job(), 1100)).toMatchObject({ owing: 1100, paidNow: 1100, credit: 0 }); // 400 deposit already paid
    expect(collectPlan(job({ laborCost: 100, parts: [] }), 0)).toMatchObject({ owing: -300, refund: 300, paidNow: 0, credit: 0 });
  });
  it("allows offline only when nothing is left on the customer's account", () => {
    expect(offlineCollectAllowed(collectPlan(unpaid, 1500))).toBe(true);
    expect(offlineCollectAllowed(collectPlan(job(), 1100))).toBe(true);
    expect(offlineCollectAllowed(collectPlan(job({ laborCost: 100, parts: [] }), 0))).toBe(true); // refund only
    expect(offlineCollectAllowed(collectPlan(unpaid, 1499))).toBe(false);
    expect(offlineCollectAllowed(collectPlan(unpaid, 0))).toBe(false);
  });
  it("a settled collect: closes the ticket with the payment, clears the passcode, leaves the open lists, no credit in the call", () => {
    const plan = collectPlan(job(), 1100);
    const c = collectCall(job(), plan, "CASH", undefined, OP, ctx);
    expect(c).toMatchObject({ method: "POST", path: "/pos/repairs/job-1/collect", body: { amount_now: 1100, method: "cash" }, label: { key: "repairs.sync.collect" } });
    const item = viewItem(c, "job-1", job());
    expect(item).toMatchObject({ status: "COLLECTED", collectedAt: ctx.now.toISOString(), finalCost: 1500, creditAmount: 0, passcode: null });
    expect(item.payments[1]).toMatchObject({ kind: "PAYMENT", amount: 1100 });
    expect(hydrateDetail(item).totals).toMatchObject({ total: 1500, paid: 1500, balanceDue: 0, credit: 0 });
    expect(viewList(c).rows[0]).toMatchObject({ status: "COLLECTED", finalCost: 1500 });
  });
  it("a deposit above the bill is handed back as a refund line", () => {
    const j = job({ laborCost: 100, parts: [] });
    const c = collectCall(j, collectPlan(j, 0), "CASH", undefined, OP, ctx);
    expect(c.body).toEqual({ amount_now: 0, method: "cash", max_credit: 0 });
    expect(viewItem(c, "job-1", j).payments[1]).toMatchObject({ kind: "REFUND", amount: 300 });
  });
});

describe("warranty ticket", () => {
  it("opens a provisional ticket linked to the original, queued behind it when the original was made offline", () => {
    const done = job({ status: "COLLECTED", collectedAt: "2026-12-02T10:00:00.000Z" });
    const c = warrantyCall(done, "Screen again", OP, ctx);
    expect(c).toMatchObject({ method: "POST", path: "/pos/repairs/job-1/warranty", body: { problem: `Screen again [${provisionalRef(tempIdForOp(OP))}]` }, tempIds: { [`tmp_${OP}`]: "job_id" } });
    expect(c.seed).toMatchObject({ ticketNumber: null, status: "RECEIVED", laborCost: 0, warrantyOfId: "job-1", parts: [], payments: [], warrantyOf: { id: "job-1", ticketNumber: 12 } });
    expect(viewList(c, listData(done)).rows[0]).toMatchObject({ id: c.tempId, ticketRef: provisionalRef(c.tempId) });
    expect(viewItem(c, "job-1", done).warrantyReturns).toMatchObject([{ id: c.tempId, status: "RECEIVED" }]);
    const offlineOriginal = job({ id: tempIdForOp(OP2), ticketNumber: null, ticketRef: "OFF-7A2D0", status: "COLLECTED" });
    expect(warrantyCall(offlineOriginal, "x", OP, ctx).path).toBe(`/pos/repairs/{{op:${OP2}:job_id}}/warranty`);
  });
});

describe("delete a ticket", () => {
  it("is refused like the server does: collected or ever paid", () => {
    expect(deleteVerdict(job())).toBe("closed"); // has a deposit
    expect(deleteVerdict(job({ payments: [] }))).toBe("ok");
    expect(deleteVerdict(job({ payments: [], status: "COLLECTED" }))).toBe("closed");
  });
  it("removes it from the list, marks its page deleted, takes it off the open-ticket list", () => {
    const j = job({ payments: [] });
    const c = deleteCall(j, OP);
    expect(c).toMatchObject({ method: "DELETE", path: "/pos/repairs/job-1", label: { key: "repairs.sync.delete" } });
    expect(viewList(c, listData(j)).rows).toEqual([]);
    expect(viewList(c, listData(j)).total).toBe(0);
    expect(viewItem(c, "job-1", j).deleted).toBe(true);
  });
});

describe("spare-part purchases", () => {
  const store = { id: "sup-1", name: "GSM Shop", balance: 1000 };
  const jobs = { "job-1": { ticketNumber: 12, ticketRef: null, deviceModel: "Galaxy S9", parts: [{ quantity: 1, unitCost: 300, unitPrice: 500 }] } };
  const base: PurchasesWire = { purchases: [], stores: [{ id: "sup-1", name: "GSM Shop", phone: "0777", balance: 1000 }], openJobs: [{ id: "job-1", ticketNumber: 12, deviceModel: "Galaxy S9", customerName: "Ahmed" }] } as unknown as PurchasesWire;
  const values = { supplierId: "sup-1", receiptNumber: "A-77", purchaseDate: "2026-12-05", amountPaid: 300, items: [{ description: "Screen", quantity: 2, unitCost: 250, repairJobId: "job-1", unitPrice: 600 }, { description: "Glue", quantity: 1, unitCost: 100 }] };

  it("checks what the server checks", () => {
    expect(purchaseTotal(values.items)).toBe(600);
    expect(purchaseProblem(values)).toBeNull();
    expect(purchaseProblem({ ...values, supplierId: undefined })).toBe("repairs.offline.err.store");
    expect(purchaseProblem({ ...values, items: [] })).toBe("repairs.offline.err.items");
    expect(purchaseProblem({ ...values, items: [{ description: "a", quantity: 0, unitCost: 1 }] })).toBe("repairs.offline.err.quantity");
    expect(purchaseProblem({ ...values, amountPaid: 601 })).toBe("repairs.offline.err.overpaid");
  });
  it("records the purchase: body, store balance, lines fitted to a job become its parts", () => {
    const c = createPurchaseCall(values, { supplier: store, jobs }, OP, ctx);
    expect(c).toMatchObject({ method: "POST", path: "/pos/repairs/purchases", tempIds: { [`tmp_${OP}`]: "purchase_id" }, label: { key: "repairs.sync.purchase", params: { store: "GSM Shop", total: 600 } } });
    expect(c.body).toMatchObject({ supplier_id: "sup-1", receipt_number: "A-77", purchase_date: "2026-12-05", amount_paid: 300, items: [{ description: "Screen", quantity: 2, unit_cost: 250, repair_job_id: "job-1", unit_price: 600 }, { description: "Glue", quantity: 1, unit_cost: 100 }] });
    const data = applyPatchesTo(base, "repairs.purchases", c.optimistic);
    expect(data.purchases[0]).toMatchObject({ id: c.tempId, totalAmount: 600, amountPaid: 300, supplier: { name: "GSM Shop" } });
    expect(data.purchases[0].items[0].repairPart).toMatchObject({ unitPrice: 600, job: { id: "job-1" } });
    expect(data.purchases[0].items[1].repairPart).toBeNull();
    expect(data.stores[0].balance).toBe(1300); // 300 left unpaid
    const item = viewItem(c, "job-1", job());
    expect(item.parts[1]).toMatchObject({ description: "Screen", unitPrice: 600, purchaseItem: { purchase: { id: c.tempId, supplier: { name: "GSM Shop" } } } });
    expect(viewList(c).rows[0].parts).toHaveLength(2);
  });
  it("a new store: the call creates it, the pages show it; a second purchase to the same pending store reuses its result instead of making a twin", () => {
    const first = createPurchaseCall({ ...values, supplierId: undefined, newStoreName: "Phone Land", newStorePhone: "0888" }, { supplier: null, jobs }, OP, ctx);
    expect(first.body).toMatchObject({ new_store_name: "Phone Land", new_store_phone: "0888" });
    expect(first.body).not.toHaveProperty("supplier_id", expect.anything());
    expect(Object.values(first.tempIds ?? {}).sort()).toEqual(["purchase_id", "supplier_id"]);
    expect(applyPatchesTo(base, "repairs.purchases", first.optimistic).stores.some((s) => s.name === "Phone Land")).toBe(true);
    const pending = findPendingStore([{ opId: OP, name: "Phone Land" }], " phone land ");
    expect(pending).toEqual({ opId: OP, name: "Phone Land" });
    const second = createPurchaseCall({ ...values, supplierId: undefined, newStoreName: "phone land" }, { supplier: null, pendingStore: pending, jobs }, OP2, ctx);
    expect(second.body).toMatchObject({ supplier_id: `{{op:${OP}:supplier_id}}` });
    expect(second.body).not.toHaveProperty("new_store_name");
    expect(findPendingStore([], "x")).toBeUndefined();
  });
  it("a line fitted to a ticket made offline names it through the creating operation", () => {
    const tmp = tempIdForOp(OP2);
    const c = createPurchaseCall({ ...values, items: [{ description: "Screen", quantity: 1, unitCost: 100, repairJobId: tmp }] }, { supplier: store, jobs: { [tmp]: { ticketNumber: null, ticketRef: provisionalRef(tmp), deviceModel: "X", parts: [] } } }, OP, ctx);
    expect((c.body as { items: { repair_job_id: string }[] }).items[0].repair_job_id).toBe(`{{op:${OP2}:job_id}}`);
    expect(applyPatchesTo(base, "repairs.purchases", c.optimistic).purchases[0].items[0].repairPart?.job.ticketRef).toBe(provisionalRef(tmp));
  });
  it("leaves a big photo out of the queued body (the server refuses a replayed body above 2,000,000 characters)", () => {
    const huge = "data:image/jpeg;base64," + "A".repeat(1_300_000);
    expect((createPurchaseCall({ ...values, image: huge }, { supplier: store, jobs }, OP, ctx).body as { image?: string }).image).toBeUndefined();
    expect((createPurchaseCall({ ...values, image: "data:image/jpeg;base64,AAAA" }, { supplier: store, jobs }, OP, ctx).body as { image?: string }).image).toBe("data:image/jpeg;base64,AAAA");
  });
  it("fit an item: only for an id the server knows; patches the purchase line and the ticket's parts", () => {
    expect(canAssignItem("item-1")).toBe(true);
    expect(canAssignItem(tmpiId(OP, "_i0"))).toBe(false);
    const purchase = { id: "pur-1", receiptNumber: "A-77", supplier: { name: "GSM Shop" }, items: [{ id: "item-1", description: "Glue", quantity: 1, unitCost: 100, repairPart: null }] };
    const c = assignItemCall(purchase, purchase.items[0], { id: "job-1", ticketNumber: 12, deviceModel: "Galaxy S9", customerName: "Ahmed", parts: jobs["job-1"].parts }, 150, OP, ctx);
    expect(c).toMatchObject({ method: "POST", path: "/pos/repairs/purchases/items/item-1/assign", body: { job_id: "job-1", unit_price: 150 }, label: { key: "repairs.sync.assign", params: { part: "Glue", ticket: "R-0012" } } });
    const data = applyPatchesTo({ ...base, purchases: [purchase] } as unknown as PurchasesWire, "repairs.purchases", c.optimistic);
    expect(data.purchases[0].items[0].repairPart).toMatchObject({ unitPrice: 150, job: { id: "job-1" } });
    expect(viewItem(c, "job-1", job()).parts[1]).toMatchObject({ description: "Glue", purchaseItemId: "item-1" });
  });
  it("fit to a ticket made offline: the job in the body is the creating operation's result", () => {
    const tmp = tempIdForOp(OP2);
    const purchase = { id: "pur-1", receiptNumber: null, supplier: { name: "S" }, items: [{ id: "item-1", description: "Glue", quantity: 1, unitCost: 100, repairPart: null }] };
    const c = assignItemCall(purchase, purchase.items[0], { id: tmp, ticketNumber: null, ticketRef: "OFF-7A2D0", deviceModel: "X", customerName: "Y", parts: [] }, 1, OP, ctx);
    expect(c.body).toEqual({ job_id: `{{op:${OP2}:job_id}}`, unit_price: 1 });
  });
  it("delete a purchase: refused if a part sits on a closed ticket; otherwise removes it, its parts and the unpaid balance", () => {
    const purchase = { id: "pur-1", receiptNumber: "A-77", totalAmount: 600, amountPaid: 300, supplier: { id: "sup-1", name: "GSM Shop", balance: 1300 }, items: [{ repairPart: { id: "part-9", job: { id: "job-1" } } }, { repairPart: null }] };
    expect(purchaseDeleteVerdict(purchase, () => "COLLECTED")).toBe("closed");
    expect(purchaseDeleteVerdict(purchase, () => "IN_REPAIR")).toBe("ok");
    expect(purchaseDeleteVerdict({ items: [{ repairPart: null }] }, () => undefined)).toBe("ok");
    const j = job({ parts: [...job().parts, { ...job().parts[0], id: "part-9" }] });
    const c = deletePurchaseCall(purchase, { "job-1": j.parts }, OP);
    expect(c).toMatchObject({ method: "DELETE", path: "/pos/repairs/purchases/pur-1", label: { key: "repairs.sync.purchase_delete", params: { store: "GSM Shop", receipt: "A-77" } } });
    const data = applyPatchesTo({ ...base, purchases: [{ id: "pur-1" }], stores: [{ id: "sup-1", name: "GSM Shop", phone: "", balance: 1300 }] } as unknown as PurchasesWire, "repairs.purchases", c.optimistic);
    expect(data.purchases).toEqual([]);
    expect(data.stores[0].balance).toBe(1000);
    expect(viewItem(c, "job-1", j).parts.map((p) => p.id)).toEqual(["part-1"]);
  });
});

describe("Stage 5 fix B", () => {
  const line = (n: number) => ({ description: `Part ${n}`, quantity: 1, unitCost: 100 });

  it("C1: a part fitted by an unsent purchase can NOT be taken off alone (that would cancel the whole receipt)", () => {
    const fitted = tmpiId(OP, "_p0");
    expect(partRemoval(fitted, new Set([OP]), false)).toBe("purchase");
    expect(partRemoval(fitted, new Set(), false)).toBe("wait");
    // only a line made all by itself (add-part / assign) maps to "cancel that operation"
    expect(partRemoval(tmpiId(OP), new Set([OP]), false)).toBe("cancel");
    expect(partRemoval(tmpiId(OP, "_i0"), new Set([OP]), false)).toBe("purchase");
    expect(opIdOfOwnTmpi(tmpiId(OP))).toBe(OP);
    expect(opIdOfOwnTmpi(tmpiId(OP, "_p0"))).toBeNull();
    // and the purchase really does make such lines
    const p = createPurchaseCall({ supplierId: "s1", amountPaid: 0, items: [{ ...line(0), repairJobId: "job-1" }] }, { supplier: { id: "s1", name: "Shop", balance: 0 }, jobs: { "job-1": { ticketNumber: 12, deviceModel: "S9", parts: [] } } }, OP, ctx);
    const part = (p.optimistic.find((x) => x.key === repairItemKey("job-1") && x.op === "append") as unknown as { row: { id: string } }).row;
    expect(part.id).toBe(tmpiId(OP, "_p0"));
    expect(partRemoval(part.id, new Set([OP]), false)).toBe("purchase");
  });

  it("I1: a collect carries max_credit 0 so the server refuses any leftover on the customer's account", () => {
    const j = job();
    expect((collectCall(j, collectPlan(j, 1100), "CASH", undefined, OP, ctx).body as { max_credit: number }).max_credit).toBe(0);
  });

  it("I3: the provisional reference is sent to Blink in the ticket's device-condition text and is found again from server data", () => {
    const c = createTicketCall({ customerName: "Sara", customerPhone: "0666123456", deviceModel: "S9", reportedProblem: "Screen", deviceCondition: "scratched", warrantyDays: 0, deposit: 0, depositMethod: "CASH" }, null, OP, ctx);
    const ref = provisionalRef(c.tempId);
    expect((c.body as { device_condition: string }).device_condition).toBe(`scratched\n[${ref}]`);
    expect(refFromText((c.body as { device_condition: string }).device_condition)).toBe(ref);
    expect((createTicketCall({ customerName: "Sara", customerPhone: "0666123456", deviceModel: "S9", reportedProblem: "x", warrantyDays: 0, deposit: 0, depositMethod: "CASH" }, null, OP, ctx).body as { device_condition: string }).device_condition).toBe(`[${ref}]`);
    // the list row built from the SERVER's answer carries it, so the till's search matches it even when the local map is gone
    const serverRow = toListRowWire({ ...hydrateListRowFixture(), id: "real-1", ticketNumber: 77, deviceCondition: `scratched\n[${ref}]` } as never);
    expect(serverRow).toMatchObject({ id: "real-1", ticketNumber: 77, ticketRef: ref });
  });

  it("I4: the create names the snapshot it seeded (so a dismissed / refused ticket leaves no ghost)", () => {
    const c = createTicketCall({ customerName: "Sara", customerPhone: "0666123456", deviceModel: "S9", reportedProblem: "x", warrantyDays: 0, deposit: 0, depositMethod: "CASH" }, null, OP, ctx);
    expect(c.seeds).toEqual([repairItemKey(c.tempId)]);
    expect(toQueueInput(c)).toMatchObject({ seeds: [repairItemKey(c.tempId)] });
    expect(toQueueInput(addPartCall(job(), { source: "manual", description: "G", quantity: 1, unitCost: 1, unitPrice: 2 }, OP, ctx))).not.toHaveProperty("seeds");
    expect(warrantyCall(job({ status: "COLLECTED" }), "again", OP, ctx).seeds).toEqual([repairItemKey(tempIdForOp(OP))]);
  });

  it("I5: a write marks stale only the keys it touches, never every repairs key", () => {
    const keys = [
      statusCall(job(), "READY", undefined, OP, ctx).invalidates,
      noteCall(job(), "hi", OP, ctx).invalidates,
      editCall(job(), { deviceModel: "x", reportedProblem: "y", estimatedCost: null, laborCost: 1, discount: 0, boxNumber: null, warrantyDays: 0 }, OP, ctx).invalidates,
      depositCall(job(), 5, "CASH", OP, ctx).invalidates,
    ];
    for (const k of keys) {
      expect(k).not.toContain("repairs.");
      expect(k).toContain(repairItemKey("job-1"));
    }
    expect(noteCall(job(), "hi", OP, ctx).invalidates).toEqual([repairItemKey("job-1")]);
    expect(statusCall(job(), "READY", undefined, OP, ctx).invalidates).not.toContain("repairs.purchases");
  });

  it("M5: the server action's limits are checked before a write is queued", () => {
    const base: IntakeValues = { customerId: "c", deviceModel: "S9", reportedProblem: "x", warrantyDays: 30, deposit: 0, depositMethod: "CASH" };
    expect(intakeProblem({ ...base, warrantyDays: 4000 })).toBe("repairs.offline.err.tooBig|3650");
    expect(intakeProblem({ ...base, deviceModel: "x".repeat(191) })).toMatch(/^repairs\.offline\.err\.tooBig\|190$/);
    expect(intakeProblem({ ...base, reportedProblem: "y".repeat(191) })).toMatch(/tooBig/);
    expect(intakeProblem({ ...base, deviceCondition: "z".repeat(1990) })).toBe("repairs.offline.err.conditionLong");
    expect(editProblem({ deviceModel: "x", reportedProblem: "y", estimatedCost: null, laborCost: 1, discount: 0, boxNumber: null, warrantyDays: 5000 })).toBe("repairs.offline.err.tooBig|3650");
    expect(partProblem({ source: "manual", description: "d".repeat(200), quantity: 1, unitCost: 1, unitPrice: 2 })).toMatch(/tooBig/);
    expect(depositProblem(-1, "CASH")).not.toBeNull();
    expect(purchaseProblem({ supplierId: "s", amountPaid: 0, items: [{ description: "d".repeat(200), quantity: 1, unitCost: 1 }] })).toMatch(/tooBig/);
    expect(problemText("repairs.offline.err.tooBig|190", (k, o) => `${k}:${o?.max}`)).toBe("repairs.offline.err.tooBig:190");
  });

  it("M4: a receipt photo past the cap is detected (never dropped quietly)", () => {
    expect(imageTooBigToQueue("x".repeat(1_200_001))).toBe(true);
    expect(imageTooBigToQueue("x".repeat(100))).toBe(false);
    expect(imageTooBigToQueue(undefined)).toBe(false);
  });

  it("M6: charges of a CANCELLED ticket are closed like a collected one", () => {
    const vals = { deviceModel: "x", reportedProblem: "y", estimatedCost: null, laborCost: 999, discount: 0, boxNumber: null, warrantyDays: 0 };
    expect(editVerdict(job({ status: "CANCELLED" }), vals)).toBe("charges_closed");
    expect(editVerdict(job({ status: "CANCELLED", laborCost: 999 }), vals)).toBe("ok");
  });

  it("M7: repair stats keys carry the period, so January's figures are not served as this month's in February", () => {
    const jan = new Date(2026, 0, 15);
    const feb = new Date(2026, 1, 3);
    expect(repairStatsKey("this-month", jan)).not.toBe(repairStatsKey("this-month", feb));
    expect(repairStatsKey("this-month", new Date(2026, 0, 2))).toBe(repairStatsKey("this-month", new Date(2026, 0, 30)));
    expect(repairStatsKey("this-year", jan)).toBe(repairStatsKey("this-year", feb));
    expect(repairStatsKey("this-year", jan)).not.toBe(repairStatsKey("this-year", new Date(2027, 0, 1)));
    expect(repairStatsKey("today", jan)).not.toBe(repairStatsKey("today", new Date(2026, 0, 16)));
    expect(statsPeriod("30d", jan)).toBe("2026-01-15");
  });

  it("M14: a customer made on this till needs a phone Blink can match", () => {
    expect(phoneIsMatchable("0555 12 34")).toBe(true);
    expect(phoneIsMatchable("123")).toBe(false);
    const base: IntakeValues = { customerName: "Sara", customerPhone: "12", deviceModel: "S9", reportedProblem: "x", warrantyDays: 0, deposit: 0, depositMethod: "CASH" };
    expect(intakeProblem({ ...base, pendingCustomerId: "c-1" })).toBe("repairs.offline.err.pendingPhone");
    expect(intakeProblem({ ...base, customerPhone: "0555123456", pendingCustomerId: "c-1" })).toBeNull();
    expect(intakeProblem(base)).toBeNull(); // a plain typed new customer is not affected
  });
});

const hydrateListRowFixture = () => ({
  id: "x", ticketNumber: 1, customerName: "A", customerPhone: "1", customerId: null, deviceModel: "d", imei: null, reportedProblem: "p", notes: null, status: "RECEIVED", estimatedCost: null, finalCost: null, boxNumber: null, deviceCondition: null, accessories: null,
  laborCost: 0, discount: 0, readyAt: null, notifiedAt: null, collectedAt: null, creditAmount: 0, dueDate: null, warrantyDays: 0, warrantyOfId: null, paidAmount: 0, createdAt: new Date(), updatedAt: new Date(), parts: [], payments: [],
});
