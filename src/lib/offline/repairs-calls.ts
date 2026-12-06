import { opRef, isTempId, type QueueApiCallInput } from "@/lib/offline/api-call";
import {
  REPAIRS_LIST_KEY,
  REPAIRS_MIN_ROLE,
  REPAIRS_PURCHASES_KEY,
  REF_TAG_RESERVE,
  listRowFromDetail,
  opIdOfTemp,
  provisionalRef,
  refPatch,
  repairItemKey,
  tempIdForOp,
  ticketLabel,
  refTag,
  withRefTag,
  type RepairDetailWire,
  type RepairListRowWire,
} from "@/lib/offline/repairs-data";
import type { ApiLabel, ApiMethod, SnapPatch } from "@/lib/offline/snapshot-types";
import { computeRepairTotals, isOpenStatus } from "@/lib/repairs";
import { IntakeSchema, PartSchema, DepositSchema, PurchaseSchema, UpdateSchema } from "@/lib/repairs-schemas";
import { roundMoney } from "@/lib/money";

/**
 * The writes of the repairs area as PURE builders: each returns the Blink API call (`method`, `path`, `body`), the label the sync
 * centre shows, and the optimistic patches for the list / ticket / purchases snapshots. The hook (`use-repair-writes`) only adds
 * what needs the database and the server actions. Server rules mirrored here are listed in docs of each builder.
 *
 * Record ids made offline: a ticket / purchase gets a temp id `tmp_<opId>` (the creating operation's id is the uuid inside it, so a
 * follow-up call finds it without a lookup); lines inside (a part, a purchase item, an event) get `tmpi_<opId>…` ids, which the
 * server never reports back, so they can only be removed by cancelling the operation that adds them.
 */

export interface CallCtx {
  now: Date;
  /** The unlocked staff member's name (shown as the author of the history line), null = the owner's own name unknown. */
  staffName: string | null;
}

export interface RepairCall {
  opId: string;
  method: ApiMethod;
  path: string;
  body?: unknown;
  label: ApiLabel;
  optimistic: SnapPatch[];
  invalidates: string[];
  tempIds?: Record<string, string>;
  /** Snapshot keys this call seeded (a created ticket's own page): fix A's `queueApiCall` deletes them when the call is dismissed or cancelled. */
  seeds?: string[];
}

/**
 * What a write marks stale (refetched the next time a page shows it). Only the keys the write really touches: the ticket, the list,
 * the stats where money moves, the purchases where a receipt or an open-ticket pick changes. The patches already show the change,
 * so nothing else needs to reload (the old catch-all "repairs." made the next list view refetch the list and up to 40 tickets).
 */
const STATS = "repairs.stats";
const LIST = REPAIRS_LIST_KEY;
const PURCHASES = REPAIRS_PURCHASES_KEY;
const touch = (jobId: string, ...more: string[]): string[] => [repairItemKey(jobId), ...more];

/** The `queueApiCall` input for a built call (the page adds what it does today online as `direct`). */
export const toQueueInput = (call: RepairCall, direct?: () => Promise<unknown>): QueueApiCallInput => ({
  method: call.method,
  path: call.path,
  ...(call.body !== undefined ? { body: call.body } : {}),
  label: call.label,
  ...(direct ? { direct } : {}),
  optimistic: call.optimistic,
  invalidates: call.invalidates,
  ...(call.tempIds ? { tempIds: call.tempIds } : {}),
  // `seeds` (snapshot keys this call created, deleted when the call is dismissed or cancelled) is a `queueApiCall` option that arrives
  // with the foundation fix. Spread through a cast so this compiles before it and is simply ignored by a `queueApiCall` that does not
  // know the field (the area also treats a refused ticket as refused on its own: see `repairs-tickets.ts`).
  ...(call.seeds?.length ? ({ seeds: call.seeds } as object) : {}),
  opId: call.opId,
  minRole: REPAIRS_MIN_ROLE,
});

// ─── ids ───

/** Line ids made offline. Different prefix from `tmp_` on purpose: swapping a temp ticket id must never touch them. */
export const tmpiId = (opId: string, suffix = ""): string => `tmpi_${opId}${suffix}`;
/** Temp id of the store a purchase creates (not a prefix of the purchase's own temp id, so swapping one never touches the other). */
export const tempSupplierOf = (opId: string): string => `tmp_s-${opId}`;
export const isTmpi = (id: unknown): boolean => typeof id === "string" && id.startsWith("tmpi_");
/** The operation that adds a line made offline (`tmpi_<uuid>…`), or null. */
export const opIdOfTmpi = (id: string): string | null => /^tmpi_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(id)?.[1] ?? null;
/**
 * The operation that made a line ALL BY ITSELF: `tmpi_<uuid>` with nothing after it (an add-part or a fit-to-ticket call). A line with a
 * suffix (`_p0`, `_i1`, `_e`, `_d`) is only one piece of a bigger operation (a purchase, a create, a collect): cancelling that
 * operation would undo much more than the line.
 */
export const opIdOfOwnTmpi = (id: string): string | null => /^tmpi_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(id)?.[1] ?? null;

/** In a path: a ticket made offline is named by the result of the operation that creates it (the server fills it in). */
export const ticketRef = (id: string): string => (isTempId(id) ? opRef(opIdOfTemp(id), "job_id") : id);

// ─── small helpers ───

const iso = (d: Date) => d.toISOString();
const byOf = (ctx: CallCtx) => (ctx.staffName ? { name: ctx.staffName } : null);
const orNull = (v: string | null | undefined): string | null => {
  const t = (v ?? "").trim();
  return t ? t : null;
};
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

const itemMerge = (id: string, fields: Record<string, unknown>): SnapPatch => ({ key: repairItemKey(id), op: "merge", fields });
const listUpdate = (id: string, fields: Record<string, unknown>): SnapPatch => ({ key: REPAIRS_LIST_KEY, at: "rows", op: "update", id, fields });
const dropOpenJob = (id: string): SnapPatch => ({ key: REPAIRS_PURCHASES_KEY, at: "openJobs", op: "remove", id });

const labelParams = (job: Pick<RepairDetailWire, "customerName" | "deviceModel" | "ticketNumber" | "ticketRef">) => ({ name: job.customerName, device: job.deviceModel, ticket: ticketLabel(job) });

const eventRow = (job: Pick<RepairDetailWire, "id">, opId: string, ctx: CallCtx, status: string, note: string | null) => ({
  id: tmpiId(opId, "_e"),
  jobId: job.id,
  status,
  note,
  createdAt: iso(ctx.now),
  by: byOf(ctx),
});

// ─── 1. create a ticket ───

export interface IntakeValues {
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  deviceModel: string;
  imei?: string;
  reportedProblem: string;
  deviceCondition?: string;
  accessories?: string;
  passcode?: string;
  notes?: string;
  estimatedCost?: number;
  laborCost?: number;
  boxNumber?: number;
  warrantyDays: number;
  deposit: number;
  depositMethod: "CASH" | "CARD";
  /** The picked customer was made on this till and has not reached Blink yet (the ticket then carries their name + phone). */
  pendingCustomerId?: string;
}

/** The customer the intake picked, when it picked one the server knows. */
export interface IntakeCustomer {
  id: string;
  name: string;
  phone: string | null;
  balance: number;
  creditLimit?: number | null;
}

/** Room left for the user's own text in the device-condition field once the provisional reference is added to it. */
export const CONDITION_ROOM = 2000 - REF_TAG_RESERVE;

/** Does this phone have enough digits for Blink to recognise a customer by it (it matches on the last nine, from six digits up)? */
export const phoneIsMatchable = (phone: string | undefined): boolean => (phone ?? "").replace(/\D/g, "").length >= 6;

/**
 * First thing wrong with an intake, as a translation key or the server's own words (the SAME zod rules the server action runs, so a
 * value Blink would refuse is refused now, not hours later at sync with the customer gone).
 */
export function intakeProblem(v: IntakeValues): string | null {
  if (!v.deviceModel.trim()) return "repairs.offline.err.device";
  if (!v.reportedProblem.trim()) return "repairs.offline.err.problem";
  if (!v.customerId && !(v.customerName?.trim() && v.customerPhone?.trim())) return "repairs.offline.err.customer";
  // A customer made on this till and not yet sent is found by their phone when the ticket arrives: without a usable phone the ticket
  // would create a second customer (or be refused), so it is stopped here.
  if (v.pendingCustomerId && !v.customerId && !phoneIsMatchable(v.customerPhone)) return "repairs.offline.err.pendingPhone";
  if ((v.deviceCondition ?? "").trim().length > CONDITION_ROOM) return "repairs.offline.err.conditionLong";
  const parsed = IntakeSchema.safeParse({
    customerId: v.customerId,
    customerName: v.customerName,
    customerPhone: v.customerPhone,
    deviceModel: v.deviceModel,
    imei: v.imei,
    reportedProblem: v.reportedProblem,
    deviceCondition: v.deviceCondition,
    accessories: v.accessories,
    passcode: v.passcode,
    notes: v.notes,
    estimatedCost: v.estimatedCost,
    laborCost: v.laborCost,
    boxNumber: v.boxNumber,
    warrantyDays: v.warrantyDays,
    deposit: v.deposit,
    depositMethod: v.depositMethod,
  });
  return parsed.success ? null : zodProblem(parsed.error.issues[0]);
}

/**
 * A server-rule failure as a translation key (`key` or `key|<number>`, see `problemText`): too long, out of range, or "not valid".
 * The server's own English sentences are not shown: the till speaks the shop's language.
 */
export function zodProblem(issue: { code: string; message?: string; maximum?: unknown } | undefined): string {
  if (!issue) return "repairs.offline.err.invalid";
  if (issue.code === "too_big" && typeof issue.maximum === "number") return `repairs.offline.err.tooBig|${issue.maximum}`;
  return "repairs.offline.err.invalid";
}

/** Text of a problem returned by the `*Problem` checks: a plain key, or `key|number` (the number is the limit shown in the sentence). */
export function problemText(problem: string, t: (key: string, opts?: Record<string, unknown>) => string): string {
  const [key, max] = problem.split("|");
  return t(key, max ? { max } : undefined);
}

/**
 * `POST /pos/repairs` body: the same mapping as the `createRepairJob` action. With `ref` (the provisional reference printed on the
 * claim ticket) the reference is written into the device-condition text so Blink keeps it: every till then finds the ticket by it.
 */
export const intakeBody = (v: IntakeValues, ref?: string) => ({
  ...(v.customerId ? { customer_id: v.customerId } : { customer_name: orNull(v.customerName) ?? undefined, customer_phone: orNull(v.customerPhone) ?? undefined }),
  device_model: v.deviceModel.trim(),
  imei: orNull(v.imei),
  reported_problem: v.reportedProblem.trim(),
  device_condition: ref ? withRefTag(v.deviceCondition, ref) : orNull(v.deviceCondition),
  accessories: orNull(v.accessories),
  passcode: orNull(v.passcode),
  notes: orNull(v.notes),
  estimated_cost: v.estimatedCost,
  labor_cost: v.laborCost,
  box_number: v.boxNumber,
  warranty_days: v.warrantyDays,
  deposit: v.deposit,
  deposit_method: v.depositMethod.toLowerCase(),
});

export interface CreateCall extends RepairCall {
  tempId: string;
  /** The ticket as the page shows it until the server answers; stored under `repairs.item.<tempId>` (a patch cannot create a snapshot). */
  seed: RepairDetailWire;
}

export function createTicketCall(v: IntakeValues, customer: IntakeCustomer | null, opId: string, ctx: CallCtx): CreateCall {
  const tempId = tempIdForOp(opId);
  const now = iso(ctx.now);
  const name = (customer?.name ?? v.customerName ?? "").trim();
  const phone = (customer?.phone ?? v.customerPhone ?? "").trim();
  const deposit = v.deposit > 0 ? roundMoney(v.deposit) : 0;
  const seed: RepairDetailWire = {
    id: tempId,
    ticketNumber: null,
    ticketRef: provisionalRef(tempId),
    customerName: name,
    customerPhone: phone,
    customerId: customer?.id ?? null,
    deviceModel: v.deviceModel.trim(),
    imei: orNull(v.imei),
    reportedProblem: v.reportedProblem.trim(),
    notes: orNull(v.notes),
    status: "RECEIVED",
    estimatedCost: v.estimatedCost ?? null,
    finalCost: null,
    boxNumber: v.boxNumber ?? null,
    deviceCondition: withRefTag(v.deviceCondition, provisionalRef(tempId)),
    accessories: orNull(v.accessories),
    laborCost: v.laborCost ?? 0,
    discount: 0,
    readyAt: null,
    notifiedAt: null,
    collectedAt: null,
    creditAmount: 0,
    dueDate: null,
    warrantyDays: v.warrantyDays,
    warrantyOfId: null,
    paidAmount: deposit,
    createdAt: now,
    updatedAt: now,
    passcode: orNull(v.passcode),
    customer: customer ? { id: customer.id, name: customer.name, phone: customer.phone, balance: customer.balance, creditLimit: customer.creditLimit ?? null } : null,
    events: [{ id: tmpiId(opId, "_e"), jobId: tempId, status: "RECEIVED", note: null, createdAt: now, by: byOf(ctx) }],
    parts: [],
    payments: deposit > 0 ? [{ id: tmpiId(opId, "_d"), jobId: tempId, kind: "DEPOSIT", amount: deposit, method: v.depositMethod, createdAt: now, cashier: byOf(ctx) }] : [],
    warrantyOf: null,
    warrantyReturns: [],
  };
  return {
    opId,
    tempId,
    seed,
    method: "POST",
    path: "/pos/repairs",
    body: intakeBody(v, seed.ticketRef ?? undefined),
    label: { key: "repairs.sync.create", params: { name: name || "—", device: seed.deviceModel } },
    optimistic: [
      { key: REPAIRS_LIST_KEY, at: "rows", op: "prepend", row: listRowFromDetail(seed) as unknown as Record<string, unknown> },
      { key: REPAIRS_LIST_KEY, op: "inc", field: "total", by: 1 },
      { key: REPAIRS_PURCHASES_KEY, at: "openJobs", op: "prepend", row: { id: tempId, ticketNumber: 0, ticketRef: seed.ticketRef, deviceModel: seed.deviceModel, customerName: name } },
      refPatch(tempId),
    ],
    invalidates: [LIST, PURCHASES, STATS, repairItemKey(tempId)],
    tempIds: { [tempId]: "job_id" },
    seeds: [repairItemKey(tempId)],
  };
}

// ─── 2. edit the ticket ───

export interface EditValues {
  deviceModel: string;
  imei?: string;
  reportedProblem: string;
  deviceCondition?: string;
  accessories?: string;
  passcode?: string;
  notes?: string;
  estimatedCost: number | null;
  laborCost: number;
  discount: number;
  boxNumber: number | null;
  warrantyDays: number;
}

/** `PATCH /pos/repairs/:id` body: always every field (the server overwrites all of them). */
export const editBody = (v: EditValues) => ({
  device_model: v.deviceModel.trim(),
  imei: orNull(v.imei),
  reported_problem: v.reportedProblem.trim(),
  device_condition: orNull(v.deviceCondition),
  accessories: orNull(v.accessories),
  passcode: orNull(v.passcode),
  notes: orNull(v.notes),
  estimated_cost: v.estimatedCost ?? null,
  labor_cost: roundMoney(v.laborCost),
  discount: roundMoney(v.discount),
  box_number: v.boxNumber ?? null,
  warranty_days: v.warrantyDays,
});

/** The server refuses a charge change on a closed (collected) job. */
export const editVerdict = (job: Pick<RepairDetailWire, "status" | "laborCost" | "discount" | "partial">, v: EditValues): "ok" | "partial" | "charges_closed" => {
  if (job.partial) return "partial";
  // The server (`!isOpenStatus`) closes the charges of a collected AND a cancelled ticket.
  if (!isOpenStatus(job.status) && (roundMoney(v.laborCost) !== roundMoney(job.laborCost) || roundMoney(v.discount) !== roundMoney(job.discount))) return "charges_closed";
  return "ok";
};

/** The server action's own rules for an edit (limits, ranges), checked before the change is queued. Null = fine. */
export function editProblem(v: EditValues): string | null {
  const parsed = UpdateSchema.safeParse({ ...v, estimatedCost: v.estimatedCost, boxNumber: v.boxNumber });
  return parsed.success ? null : zodProblem(parsed.error.issues[0]);
}

export function editCall(job: RepairDetailWire, v: EditValues, opId: string, ctx: CallCtx): RepairCall {
  const fields = {
    deviceModel: v.deviceModel.trim(),
    imei: orNull(v.imei),
    reportedProblem: v.reportedProblem.trim(),
    deviceCondition: orNull(v.deviceCondition),
    accessories: orNull(v.accessories),
    passcode: orNull(v.passcode),
    notes: orNull(v.notes),
    estimatedCost: v.estimatedCost ?? null,
    laborCost: roundMoney(v.laborCost),
    discount: roundMoney(v.discount),
    boxNumber: v.boxNumber ?? null,
    warrantyDays: v.warrantyDays,
    updatedAt: iso(ctx.now),
  };
  const { passcode: _p, notes: _n, deviceCondition: _c, accessories: _a, ...listFields } = fields;
  void [_p, _n, _c, _a];
  return {
    opId,
    method: "PATCH",
    path: `/pos/repairs/${ticketRef(job.id)}`,
    body: editBody(v),
    label: { key: "repairs.sync.edit", params: labelParams(job) },
    optimistic: [itemMerge(job.id, fields), listUpdate(job.id, listFields)],
    invalidates: touch(job.id, LIST, STATS),
  };
}

// ─── 3. status, note, notified ───

/** `POST /pos/repairs/:id/status`. Collecting goes through `collectCall`. */
export function statusCall(job: RepairDetailWire, status: string, note: string | undefined, opId: string, ctx: CallCtx): RepairCall {
  const text = note?.trim().slice(0, 190) || undefined;
  const readyAt = status === "READY" ? iso(ctx.now) : undefined;
  const fields = { status, updatedAt: iso(ctx.now), ...(readyAt ? { readyAt } : {}) };
  const closes = !isOpenStatus(status);
  return {
    opId,
    method: "POST",
    path: `/pos/repairs/${ticketRef(job.id)}/status`,
    body: { status, note: text },
    label: { key: `repairs.sync.status.${status}`, params: labelParams(job) },
    optimistic: [
      itemMerge(job.id, fields),
      { key: repairItemKey(job.id), at: "events", op: "prepend", row: eventRow(job, opId, ctx, status, text ?? null) },
      listUpdate(job.id, fields),
      ...(closes ? [dropOpenJob(job.id)] : []),
    ],
    invalidates: closes ? touch(job.id, LIST, PURCHASES, STATS) : touch(job.id, LIST),
  };
}

/** `POST /pos/repairs/:id/events`: a note on the timeline (the server stamps it with the ticket's current status). */
export function noteCall(job: RepairDetailWire, note: string, opId: string, ctx: CallCtx): RepairCall {
  const text = note.trim().slice(0, 190);
  return {
    opId,
    method: "POST",
    path: `/pos/repairs/${ticketRef(job.id)}/events`,
    body: { note: text },
    label: { key: "repairs.sync.note", params: labelParams(job) },
    optimistic: [{ key: repairItemKey(job.id), at: "events", op: "prepend", row: eventRow(job, opId, ctx, job.status, text) }],
    invalidates: touch(job.id),
  };
}

/** `POST /pos/repairs/:id/notified`: records that the customer was told. The server sends nothing. */
export function notifiedCall(job: RepairDetailWire, opId: string, ctx: CallCtx): RepairCall {
  const fields = { notifiedAt: iso(ctx.now), updatedAt: iso(ctx.now) };
  return {
    opId,
    method: "POST",
    path: `/pos/repairs/${ticketRef(job.id)}/notified`,
    label: { key: "repairs.sync.notified", params: labelParams(job) },
    optimistic: [itemMerge(job.id, fields), { key: repairItemKey(job.id), at: "events", op: "prepend", row: eventRow(job, opId, ctx, job.status, "Customer notified") }, listUpdate(job.id, { notifiedAt: fields.notifiedAt })],
    invalidates: touch(job.id, LIST),
  };
}

// ─── 4. parts ───

export type PartInput =
  | { source: "inventory"; productId: string; description: string; quantity: number; unitPrice: number; unitCost: number }
  | { source: "manual"; description: string; quantity: number; unitCost: number; unitPrice: number };

/** The server action's rules for a part (limits, ranges). Null = fine. */
export function partProblem(part: PartInput): string | null {
  const parsed = PartSchema.safeParse(part);
  return parsed.success ? null : zodProblem(parsed.error.issues[0]);
}

const partsLite = (job: RepairDetailWire, omitId?: string) => job.parts.filter((p) => p.id !== omitId).map((p) => ({ quantity: p.quantity, unitCost: p.unitCost, unitPrice: p.unitPrice }));

/** `POST /pos/repairs/:id/parts`. Answers no part id: the new part can only be taken off again by cancelling this operation. */
export function addPartCall(job: RepairDetailWire, part: PartInput, opId: string, ctx: CallCtx): RepairCall {
  const id = tmpiId(opId);
  const row = {
    id,
    jobId: job.id,
    description: part.description,
    quantity: part.quantity,
    unitCost: part.unitCost,
    unitPrice: part.unitPrice,
    productId: part.source === "inventory" ? part.productId : null,
    purchaseItemId: null,
    createdAt: iso(ctx.now),
    purchaseItem: null,
  };
  return {
    opId,
    method: "POST",
    path: `/pos/repairs/${ticketRef(job.id)}/parts`,
    body:
      part.source === "inventory"
        ? { source: "inventory", product_id: part.productId, quantity: part.quantity, unit_price: part.unitPrice }
        : { source: "manual", description: part.description, quantity: part.quantity, unit_cost: part.unitCost, unit_price: part.unitPrice },
    label: { key: "repairs.sync.part_add", params: { ...labelParams(job), part: part.description, qty: part.quantity } },
    optimistic: [
      { key: repairItemKey(job.id), at: "parts", op: "append", row },
      listUpdate(job.id, { parts: [...partsLite(job), { quantity: part.quantity, unitCost: part.unitCost, unitPrice: part.unitPrice }] }),
    ],
    invalidates: touch(job.id, LIST, STATS),
  };
}

/** `DELETE /pos/repairs/parts/:partId` for a part the server knows. (A part added offline is removed by cancelling its operation.) */
export function removePartCall(job: RepairDetailWire, partId: string, opId: string): RepairCall {
  const part = job.parts.find((p) => p.id === partId);
  return {
    opId,
    method: "DELETE",
    path: `/pos/repairs/parts/${partId}`,
    label: { key: "repairs.sync.part_remove", params: { ...labelParams(job), part: part?.description ?? "" } },
    optimistic: [{ key: repairItemKey(job.id), at: "parts", op: "remove", id: partId }, listUpdate(job.id, { parts: partsLite(job, partId) })],
    invalidates: touch(job.id, LIST, STATS),
  };
}

/**
 * Can the "remove" button act?
 *  - a part the server knows: `queue` (a DELETE is queued);
 *  - a part added on its own offline (`tmpi_<opId>`): `cancel` while that operation still waits (only that part goes away);
 *  - a part fitted by a spare-part PURCHASE still waiting (`tmpi_<purchaseOpId>_p<n>`): `purchase` - it cannot be taken off alone
 *    (cancelling would delete the whole receipt, its supplier debt and the other lines); the page explains and points to the purchase;
 *  - anything else offline (its operation was sent meanwhile): `wait`.
 */
export function partRemoval(partId: string, pendingOpIds: ReadonlySet<string>, partial?: boolean): "queue" | "cancel" | "purchase" | "wait" | "unavailable" {
  if (partial) return "unavailable";
  if (!isTmpi(partId)) return "queue";
  const own = opIdOfOwnTmpi(partId);
  if (own) return pendingOpIds.has(own) ? "cancel" : "wait";
  const piece = opIdOfTmpi(partId);
  return piece && pendingOpIds.has(piece) ? "purchase" : "wait";
}

// ─── 5. payments ───

/** The server action's rules for a deposit. Null = fine. */
export function depositProblem(amount: number, method: "CASH" | "CARD"): string | null {
  const parsed = DepositSchema.safeParse({ amount, method });
  return parsed.success ? null : zodProblem(parsed.error.issues[0]);
}

/** `POST /pos/repairs/:id/payments`: a deposit. */
export function depositCall(job: RepairDetailWire, amount: number, method: "CASH" | "CARD", opId: string, ctx: CallCtx): RepairCall {
  const payment = { id: tmpiId(opId), jobId: job.id, kind: "DEPOSIT", amount: roundMoney(amount), method, createdAt: iso(ctx.now), cashier: byOf(ctx) };
  return {
    opId,
    method: "POST",
    path: `/pos/repairs/${ticketRef(job.id)}/payments`,
    body: { amount, method: method.toLowerCase() },
    label: { key: "repairs.sync.deposit", params: { ...labelParams(job), amount: roundMoney(amount) } },
    optimistic: [
      { key: repairItemKey(job.id), at: "payments", op: "append", row: payment },
      itemMerge(job.id, { paidAmount: roundMoney(num(job.paidAmount) + amount) }),
      listUpdate(job.id, { payments: [...job.payments.map((p) => ({ kind: p.kind, amount: p.amount })), { kind: "DEPOSIT", amount: roundMoney(amount) }] }),
    ],
    invalidates: touch(job.id, LIST, STATS),
  };
}

// ─── 6. collect (hand the device back) ───

export interface CollectPlan {
  total: number;
  owing: number;
  /** What is taken now (never more than owing). */
  paidNow: number;
  /** Put on the customer's account. */
  credit: number;
  /** Deposit paid back to the customer. */
  refund: number;
}

export function collectPlan(job: Pick<RepairDetailWire, "laborCost" | "discount" | "creditAmount" | "parts" | "payments">, amountNow: number): CollectPlan {
  const totals = computeRepairTotals({ laborCost: job.laborCost, discount: job.discount, creditAmount: job.creditAmount, parts: job.parts, payments: job.payments });
  const owing = totals.balanceDue;
  const paidNow = owing > 0 ? Math.min(Math.max(num(amountNow), 0), owing) : 0;
  return { total: totals.total, owing, paidNow: roundMoney(paidNow), credit: owing > 0 ? roundMoney(owing - paidNow) : 0, refund: owing < 0 ? roundMoney(-owing) : 0 };
}

/**
 * Collecting WITHOUT internet is only allowed when the bill is settled at the counter right now (cash or card taken, or a deposit that
 * covers it). Leaving any part on the customer's account is refused: the server may refuse it for the credit limit after the customer
 * has already left with the device.
 */
export const offlineCollectAllowed = (plan: Pick<CollectPlan, "credit">): boolean => plan.credit <= 0;

/**
 * `POST /pos/repairs/:id/collect`. Only built for a plan without credit (see `offlineCollectAllowed`). The body always carries
 * `max_credit: 0`: the plan was worked out from the copy on THIS PC, and the server refuses (`repair_credit_exceeded`, nothing
 * collected) if, at the moment it replays, anything would still go on the customer's account (an earlier change refused, another till
 * having added a part...). The call is also made to WAIT for every earlier waiting change of the same ticket (`repairs-tickets.ts`).
 */
export function collectCall(job: RepairDetailWire, plan: CollectPlan, method: "CASH" | "CARD", dueDate: string | undefined, opId: string, ctx: CallCtx): RepairCall {
  const payments = job.payments.map((p) => ({ kind: p.kind, amount: p.amount }));
  const newPay = plan.paidNow > 0 ? { id: tmpiId(opId, "_p"), jobId: job.id, kind: "PAYMENT", amount: plan.paidNow, method, createdAt: iso(ctx.now), cashier: byOf(ctx) } : plan.refund > 0 ? { id: tmpiId(opId, "_p"), jobId: job.id, kind: "REFUND", amount: plan.refund, method, createdAt: iso(ctx.now), cashier: byOf(ctx) } : null;
  const fields = { status: "COLLECTED", collectedAt: iso(ctx.now), finalCost: plan.total, creditAmount: plan.credit, dueDate: null as string | null, passcode: null as string | null, updatedAt: iso(ctx.now) };
  return {
    opId,
    method: "POST",
    path: `/pos/repairs/${ticketRef(job.id)}/collect`,
    body: { amount_now: plan.paidNow, method: method.toLowerCase(), max_credit: 0, ...(plan.credit > 0 && dueDate ? { due_date: dueDate } : {}) },
    label: { key: "repairs.sync.collect", params: labelParams(job) },
    optimistic: [
      itemMerge(job.id, fields),
      ...(newPay ? [{ key: repairItemKey(job.id), at: "payments", op: "append" as const, row: newPay }] : []),
      { key: repairItemKey(job.id), at: "events", op: "prepend", row: eventRow(job, opId, ctx, "COLLECTED", null) },
      listUpdate(job.id, { status: "COLLECTED", collectedAt: fields.collectedAt, finalCost: plan.total, creditAmount: plan.credit, dueDate: null, updatedAt: fields.updatedAt, payments: newPay ? [...payments, { kind: newPay.kind, amount: newPay.amount }] : payments }),
      dropOpenJob(job.id),
    ],
    invalidates: touch(job.id, LIST, PURCHASES, STATS),
  };
}

// ─── 7. warranty ticket ───

export interface WarrantyCall extends RepairCall {
  tempId: string;
  seed: RepairDetailWire;
}

/** `POST /pos/repairs/:id/warranty`: a new ticket for the same device (labour 0), linked to the original. */
export function warrantyCall(original: RepairDetailWire, problem: string, opId: string, ctx: CallCtx): WarrantyCall {
  const tempId = tempIdForOp(opId);
  const now = iso(ctx.now);
  const text = problem.trim().slice(0, 190);
  const seed: RepairDetailWire = {
    ...original,
    id: tempId,
    ticketNumber: null,
    ticketRef: provisionalRef(tempId),
    reportedProblem: text,
    notes: null,
    status: "RECEIVED",
    estimatedCost: null,
    finalCost: null,
    boxNumber: null,
    laborCost: 0,
    discount: 0,
    readyAt: null,
    notifiedAt: null,
    collectedAt: null,
    creditAmount: 0,
    dueDate: null,
    warrantyDays: 0,
    warrantyOfId: original.id,
    paidAmount: 0,
    createdAt: now,
    updatedAt: now,
    passcode: null,
    events: [{ id: tmpiId(opId, "_e"), jobId: tempId, status: "RECEIVED", note: "Warranty return", createdAt: now, by: byOf(ctx) }],
    parts: [],
    payments: [],
    warrantyOf: { id: original.id, ticketNumber: original.ticketNumber ?? 0, ticketRef: original.ticketRef ?? null },
    warrantyReturns: [],
    partial: undefined,
    deleted: undefined,
  };
  return {
    opId,
    tempId,
    seed,
    method: "POST",
    path: `/pos/repairs/${ticketRef(original.id)}/warranty`,
    // The claim ticket's provisional reference rides in the problem text so Blink keeps it (the warranty call has no free field besides this).
    body: { problem: `${text.slice(0, 190 - REF_TAG_RESERVE)} ${refTag(seed.ticketRef ?? provisionalRef(tempId))}` },
    label: { key: "repairs.sync.warranty", params: labelParams(original) },
    optimistic: [
      { key: REPAIRS_LIST_KEY, at: "rows", op: "prepend", row: listRowFromDetail(seed) as unknown as Record<string, unknown> },
      { key: REPAIRS_LIST_KEY, op: "inc", field: "total", by: 1 },
      { key: repairItemKey(original.id), at: "warrantyReturns", op: "append", row: { id: tempId, ticketNumber: 0, ticketRef: seed.ticketRef, status: "RECEIVED", createdAt: now } },
      { key: REPAIRS_PURCHASES_KEY, at: "openJobs", op: "prepend", row: { id: tempId, ticketNumber: 0, ticketRef: seed.ticketRef, deviceModel: seed.deviceModel, customerName: seed.customerName } },
      refPatch(tempId),
    ],
    invalidates: [LIST, PURCHASES, STATS, repairItemKey(tempId), repairItemKey(original.id)],
    tempIds: { [tempId]: "job_id" },
    seeds: [repairItemKey(tempId)],
  };
}

// ─── 8. delete a ticket ───

/** The server refuses to delete a collected job or one that ever had a payment ("cancel it instead"). Same rule, checked here. */
export const deleteVerdict = (job: Pick<RepairDetailWire, "status" | "payments">): "ok" | "closed" => (job.status === "COLLECTED" || job.payments.length > 0 ? "closed" : "ok");

/** `DELETE /pos/repairs/:id`. */
export function deleteCall(job: RepairDetailWire, opId: string): RepairCall {
  return {
    opId,
    method: "DELETE",
    path: `/pos/repairs/${ticketRef(job.id)}`,
    label: { key: "repairs.sync.delete", params: labelParams(job) },
    optimistic: [
      { key: REPAIRS_LIST_KEY, at: "rows", op: "remove", id: job.id },
      { key: REPAIRS_LIST_KEY, op: "inc", field: "total", by: -1, min: 0 },
      itemMerge(job.id, { deleted: true }),
      dropOpenJob(job.id),
    ],
    invalidates: touch(job.id, LIST, PURCHASES, STATS),
  };
}

// ─── 9. spare-part purchases ───

export interface PurchaseLine {
  description: string;
  quantity: number;
  unitCost: number;
  repairJobId?: string;
  unitPrice?: number;
}

export interface PurchaseValues {
  supplierId?: string;
  newStoreName?: string;
  newStorePhone?: string;
  receiptNumber?: string;
  /** YYYY-MM-DD */
  purchaseDate?: string;
  amountPaid: number;
  notes?: string;
  items: PurchaseLine[];
  image?: string;
  scanData?: unknown;
}

/** A queued purchase made offline that already creates the same new store: later purchases reuse it instead of creating a twin. */
export interface PendingStore {
  opId: string;
  name: string;
}

/** Past this many characters of photo the queued call would be refused for size (the server caps a replayed body at 2,000,000). */
export const MAX_QUEUED_IMAGE_CHARS = 1_200_000;

/** Is the receipt photo too big to be kept in a queued call? (Then it cannot be sent later: the user is told, never left guessing.) */
export const imageTooBigToQueue = (image: string | undefined | null): boolean => !!image && image.length > MAX_QUEUED_IMAGE_CHARS;

export const purchaseTotal = (items: Pick<PurchaseLine, "quantity" | "unitCost">[]): number => roundMoney(items.reduce((s, i) => s + roundMoney(i.quantity * i.unitCost), 0));

export function purchaseProblem(v: PurchaseValues): string | null {
  if (!v.supplierId && !v.newStoreName?.trim()) return "repairs.offline.err.store";
  if (!v.items.length || v.items.some((i) => !i.description.trim())) return "repairs.offline.err.items";
  if (v.items.some((i) => !(i.quantity > 0))) return "repairs.offline.err.quantity";
  if (v.amountPaid > purchaseTotal(v.items)) return "repairs.offline.err.overpaid";
  // The server action's own limits (190-character texts...), so a value Blink would refuse is refused now.
  const parsed = PurchaseSchema.safeParse({ ...v, image: undefined, scanData: undefined });
  return parsed.success ? null : zodProblem(parsed.error.issues[0]);
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const findPendingStore = (stores: PendingStore[], name: string | undefined): PendingStore | undefined => (name?.trim() ? stores.find((s) => sameName(s.name, name)) : undefined);

export interface PurchaseCall extends RepairCall {
  tempId: string;
}

export interface PurchaseEnv {
  /** The existing store picked (name + balance), when one was. */
  supplier: { id: string; name: string; balance: number } | null;
  pendingStore?: PendingStore;
  /** What is known of the jobs lines are fitted to (for the patched counts); unknown jobs just skip their patch. */
  jobs: Record<string, { ticketNumber: number | null; ticketRef?: string | null; deviceModel: string; parts: RepairListRowWire["parts"]; detail?: boolean }>;
}

/** `POST /pos/repairs/purchases`. Answers `{ purchase_id, supplier_id }` and NO item ids. */
export function createPurchaseCall(v: PurchaseValues, env: PurchaseEnv, opId: string, ctx: CallCtx): PurchaseCall {
  const tempId = tempIdForOp(opId);
  const tempSupplier = tempSupplierOf(opId);
  const now = iso(ctx.now);
  const total = purchaseTotal(v.items);
  const paid = roundMoney(v.amountPaid);
  const unpaid = roundMoney(Math.max(0, total - paid));
  const useNew = !v.supplierId;
  const reuse = useNew ? env.pendingStore : undefined;
  const supplierId = v.supplierId ?? (reuse ? opRef(reuse.opId, "supplier_id") : undefined);
  const storeName = (env.supplier?.name ?? v.newStoreName ?? "").trim();
  // A photo past the cap is NOT queued (the replayed body is capped); the hook refuses offline and warns when it still got queued.
  const includeImage = !!v.image && !imageTooBigToQueue(v.image);
  const body = {
    supplier_id: supplierId,
    ...(!supplierId ? { new_store_name: v.newStoreName?.trim(), new_store_phone: orNull(v.newStorePhone) ?? undefined } : {}),
    receipt_number: orNull(v.receiptNumber),
    purchase_date: v.purchaseDate || undefined,
    amount_paid: paid,
    notes: orNull(v.notes),
    scan_data: includeImage ? v.scanData : undefined,
    image: includeImage ? v.image : undefined,
    items: v.items.map((i) => ({
      description: i.description.trim(),
      quantity: i.quantity,
      unit_cost: i.unitCost,
      repair_job_id: i.repairJobId ? ticketRef(i.repairJobId) : undefined,
      unit_price: i.unitPrice,
    })),
  };
  const supplierRow = { id: env.supplier?.id ?? (reuse ? tempSupplierOf(reuse.opId) : tempSupplier), name: storeName, balance: roundMoney((env.supplier?.balance ?? 0) + unpaid) };
  const items = v.items.map((i, n) => {
    const job = i.repairJobId ? env.jobs[i.repairJobId] : undefined;
    return {
      id: tmpiId(opId, `_i${n}`),
      purchaseId: tempId,
      description: i.description.trim(),
      quantity: i.quantity,
      unitCost: i.unitCost,
      repairPart:
        i.repairJobId && job
          ? { id: tmpiId(opId, `_p${n}`), unitPrice: i.unitPrice ?? i.unitCost, job: { id: i.repairJobId, ticketNumber: job.ticketNumber ?? 0, ticketRef: job.ticketRef ?? null, deviceModel: job.deviceModel } }
          : null,
    };
  });
  const row = {
    id: tempId,
    supplierId: supplierRow.id,
    receiptNumber: orNull(v.receiptNumber),
    purchaseDate: v.purchaseDate ? `${v.purchaseDate}T00:00:00.000Z` : now,
    totalAmount: total,
    amountPaid: paid,
    notes: orNull(v.notes),
    supplier: { id: supplierRow.id, name: storeName, balance: supplierRow.balance },
    items,
    receiptImage: null,
    createdBy: byOf(ctx),
  };
  const patches: SnapPatch[] = [{ key: REPAIRS_PURCHASES_KEY, at: "purchases", op: "prepend", row }];
  if (env.supplier) patches.push({ key: REPAIRS_PURCHASES_KEY, at: "stores", op: "update", id: env.supplier.id, fields: { balance: supplierRow.balance } });
  else if (reuse) patches.push({ key: REPAIRS_PURCHASES_KEY, at: "stores", op: "update", id: supplierRow.id, fields: { balance: supplierRow.balance } });
  else patches.push({ key: REPAIRS_PURCHASES_KEY, at: "stores", op: "append", row: { id: tempSupplier, name: storeName, phone: orNull(v.newStorePhone) ?? "", balance: unpaid } });
  // Lines fitted to a job become parts of that job at once.
  const perJob = new Map<string, { part: Record<string, unknown>; lite: RepairListRowWire["parts"][number] }[]>();
  v.items.forEach((i, n) => {
    if (!i.repairJobId || !env.jobs[i.repairJobId]) return;
    const unitPrice = i.unitPrice ?? i.unitCost;
    const part = { id: tmpiId(opId, `_p${n}`), jobId: i.repairJobId, description: i.description.trim(), quantity: i.quantity, unitCost: i.unitCost, unitPrice, productId: null, purchaseItemId: tmpiId(opId, `_i${n}`), createdAt: now, purchaseItem: { purchase: { id: tempId, receiptNumber: orNull(v.receiptNumber), supplier: { name: storeName } } } };
    perJob.set(i.repairJobId, [...(perJob.get(i.repairJobId) ?? []), { part, lite: { quantity: i.quantity, unitCost: i.unitCost, unitPrice } }]);
  });
  for (const [jobId, added] of perJob) {
    for (const a of added) patches.push({ key: repairItemKey(jobId), at: "parts", op: "append", row: a.part });
    patches.push(listUpdate(jobId, { parts: [...env.jobs[jobId].parts, ...added.map((a) => a.lite)] }));
  }
  return {
    opId,
    tempId,
    method: "POST",
    path: "/pos/repairs/purchases",
    body,
    label: { key: "repairs.sync.purchase", params: { store: storeName || "—", total: total } },
    optimistic: patches,
    invalidates: [PURCHASES, LIST, STATS, ...Object.keys(env.jobs).map(repairItemKey)],
    tempIds: { [tempId]: "purchase_id", ...(!env.supplier && !reuse ? { [tempSupplier]: "supplier_id" } : {}) },
  };
}

export interface PurchaseItemRef {
  id: string;
  description: string;
  quantity: number;
  unitCost: number;
}

/** A purchase item can be fitted only when the server knows its id (not for a purchase still waiting to be sent). */
export const canAssignItem = (itemId: string): boolean => !isTmpi(itemId);

/** `POST /pos/repairs/purchases/items/:itemId/assign`. */
export function assignItemCall(
  purchase: { id: string; receiptNumber: string | null; supplier: { name: string }; items: { id: string; description: string; quantity: number; unitCost: number; repairPart: unknown }[] },
  item: PurchaseItemRef,
  job: { id: string; ticketNumber: number | null; ticketRef?: string | null; deviceModel: string; customerName: string; parts: RepairListRowWire["parts"] },
  unitPrice: number,
  opId: string,
  ctx: CallCtx
): RepairCall {
  const now = iso(ctx.now);
  const part = { id: tmpiId(opId), jobId: job.id, description: item.description, quantity: item.quantity, unitCost: item.unitCost, unitPrice, productId: null, purchaseItemId: item.id, createdAt: now, purchaseItem: { purchase: { id: purchase.id, receiptNumber: purchase.receiptNumber, supplier: { name: purchase.supplier.name } } } };
  const items = purchase.items.map((i) => (i.id === item.id ? { ...i, repairPart: { id: part.id, unitPrice, job: { id: job.id, ticketNumber: job.ticketNumber ?? 0, ticketRef: job.ticketRef ?? null, deviceModel: job.deviceModel } } } : i));
  return {
    opId,
    method: "POST",
    path: `/pos/repairs/purchases/items/${item.id}/assign`,
    body: { job_id: ticketRef(job.id), unit_price: unitPrice },
    label: { key: "repairs.sync.assign", params: { part: item.description, ticket: ticketLabel(job), name: job.customerName } },
    optimistic: [
      { key: REPAIRS_PURCHASES_KEY, at: "purchases", op: "update", id: purchase.id, fields: { items } },
      { key: repairItemKey(job.id), at: "parts", op: "append", row: part },
      listUpdate(job.id, { parts: [...job.parts, { quantity: item.quantity, unitCost: item.unitCost, unitPrice }] }),
    ],
    invalidates: touch(job.id, PURCHASES, LIST, STATS),
  };
}

/** The server refuses to delete a purchase that has a part on a collected or cancelled job. */
export const purchaseDeleteVerdict = (purchase: { items: { repairPart: { job: { id: string } } | null }[] }, statusOfJob: (id: string) => string | undefined): "ok" | "closed" =>
  purchase.items.some((i) => i.repairPart && !isOpenStatus(statusOfJob(i.repairPart.job.id) ?? "RECEIVED")) ? "closed" : "ok";

/** `DELETE /pos/repairs/purchases/:id` (a purchase the server knows; one still waiting is removed by cancelling its operation). */
export function deletePurchaseCall(
  purchase: { id: string; receiptNumber: string | null; totalAmount: number; amountPaid: number; supplier: { id: string; name: string; balance: number }; items: { repairPart: { id: string; job: { id: string } } | null }[] },
  jobParts: Record<string, { id: string; quantity: number; unitCost: number; unitPrice: number }[]>,
  opId: string
): RepairCall {
  const unpaid = roundMoney(Math.max(0, purchase.totalAmount - purchase.amountPaid));
  const patches: SnapPatch[] = [
    { key: REPAIRS_PURCHASES_KEY, at: "purchases", op: "remove", id: purchase.id },
    { key: REPAIRS_PURCHASES_KEY, at: "stores", op: "update", id: purchase.supplier.id, fields: { balance: roundMoney(Math.max(0, purchase.supplier.balance - unpaid)) } },
  ];
  const removed = new Map<string, Set<string>>();
  for (const i of purchase.items) if (i.repairPart) removed.set(i.repairPart.job.id, new Set([...(removed.get(i.repairPart.job.id) ?? []), i.repairPart.id]));
  for (const [jobId, ids] of removed) {
    for (const id of ids) patches.push({ key: repairItemKey(jobId), at: "parts", op: "remove", id });
    const rest = (jobParts[jobId] ?? []).filter((p) => !ids.has(p.id));
    if (jobParts[jobId]) patches.push(listUpdate(jobId, { parts: rest.map((p) => ({ quantity: p.quantity, unitCost: p.unitCost, unitPrice: p.unitPrice })) }));
  }
  return {
    opId,
    method: "DELETE",
    path: `/pos/repairs/purchases/${purchase.id}`,
    label: { key: "repairs.sync.purchase_delete", params: { store: purchase.supplier.name, receipt: purchase.receiptNumber ?? "—" } },
    optimistic: patches,
    invalidates: [PURCHASES, LIST, STATS, ...purchase.items.flatMap((i) => (i.repairPart ? [repairItemKey(i.repairPart.job.id)] : []))],
  };
}
