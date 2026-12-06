import { computeRepairTotals, formatTicket, isOpenStatus, warrantyStatus } from "@/lib/repairs";
import type { PartPurchaseListData, PartPurchaseRow, RepairJobDetail, RepairJobListItem, RepairPaymentKind } from "@/lib/blink/types/repairs";
import { snapKey } from "@/lib/offline/snapshots";

/**
 * Repairs offline: what is stored per snapshot, and the pure helpers around it (trim, hydrate, provisional ticket reference).
 *
 * Snapshots hold JSON ("wire") forms of the view models the screens already use: dates are ISO strings, and totals / warranty are
 * NOT stored (they are derived when the snapshot is read, so an optimistic patch never has to recompute them).
 *
 *   repairs.list            RepairListData      trimmed list rows (the fields the list screen shows)
 *   repairs.item.<id>       RepairDetailWire    one ticket in full (prefetched from the list)
 *   repairs.purchases       PurchasesWire       part purchases (last PURCHASES_KEEP), stores, open jobs
 *   repairs.stats.range=<k> RepairStats         server-computed, never recomputed here
 *   repairs.refs            Record<string,string>  provisional ticket reference <-> ticket id (see `refPatch`)
 */

/** Who may see repairs data: owner, manager, repair (the `/repairs` family in the middleware). */
export const REPAIRS_MIN_ROLE = "admin_repair" as const;
export const REPAIRS_LIST_KEY = "repairs.list";
export const REPAIRS_PURCHASES_KEY = "repairs.purchases";
export const REPAIRS_REFS_KEY = "repairs.refs";
/** Every repairs snapshot starts with this: the prefix to refetch after a change. */
export const REPAIRS_PREFIX = "repairs.";
export const repairItemKey = (id: string): string => snapKey("repairs.item", id);
/**
 * The calendar period a stats range means today: the local day (today / 7d / 30d), the month, or the year. Part of the key, so a
 * snapshot saved in January is never served as "this month" in February (offline it shows "not saved" instead of the wrong figures).
 */
export function statsPeriod(range: string, now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  if (range === "this-year") return String(now.getFullYear());
  if (range === "this-month") return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
export const repairStatsKey = (range: string, now: Date = new Date()): string => snapKey("repairs.stats", { range, on: statsPeriod(range, now) });

// ─── Size policy ───

/** The list is unpaged on the server. Open tickets are always kept; of the closed ones the newest are kept up to this many... */
export const LIST_CLOSED_KEEP = 600;
/** ...and the stored list stays under this size (a snapshot above 2 MB is not stored at all). */
export const LIST_BUDGET_BYTES = 1_700_000;
/** Part purchases kept in the snapshot (each carries its lines). */
export const PURCHASES_KEEP = 200;

// ─── Wire shapes ───

export type PartLite = { quantity: number; unitCost: number; unitPrice: number };
export type PayLite = { kind: RepairPaymentKind; amount: number };

export interface RepairListRowWire {
  id: string;
  /** null while the ticket exists only on this till (see `ticketRef`). */
  ticketNumber: number | null;
  /** The provisional reference of a ticket not yet sent ("OFF-3F9A1"). Absent once the server gave a real number. */
  ticketRef?: string | null;
  customerName: string;
  customerPhone: string;
  customerId: string | null;
  deviceModel: string;
  imei: string | null;
  reportedProblem: string;
  status: string;
  boxNumber: number | null;
  estimatedCost: number | null;
  finalCost: number | null;
  laborCost: number;
  discount: number;
  creditAmount: number;
  warrantyDays: number;
  warrantyOfId: string | null;
  readyAt: string | null;
  notifiedAt: string | null;
  collectedAt: string | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  parts: PartLite[];
  payments: PayLite[];
}

export interface RepairListData {
  rows: RepairListRowWire[];
  /** True when older closed tickets were left out of the stored copy. */
  trimmed: boolean;
  /** How many tickets the server has (rows.length when nothing was left out). */
  total: number;
}

type JsonOf<T> = T extends Date ? string : T extends (infer U)[] ? JsonOf<U>[] : T extends object ? { [K in keyof T]: JsonOf<T[K]> } : T;

/** A whole ticket as stored. `partial` = built from the list row (no parts detail, events or passcode). */
export type RepairDetailWire = Omit<JsonOf<RepairJobDetail>, "totals" | "warranty" | "ticketNumber"> & {
  ticketNumber: number | null;
  ticketRef?: string | null;
  partial?: boolean;
  /** Deleted on this till (the delete is waiting to be sent). */
  deleted?: boolean;
};

export type PurchasesWire = JsonOf<PartPurchaseListData>;

// ─── Provisional ticket reference ───

/** "tmp_6f1c9a2e-…" -> the uuid, which is also the id of the operation that creates the record. */
export const tempUuid = (tempId: string): string => tempId.replace(/^tmp_/, "");
export const opIdOfTemp = tempUuid;
/** The temp id of a record whose creating operation has this id. */
export const tempIdForOp = (opId: string): string => `tmp_${opId}`;

/** Short, readable and unique on this till: "OFF-3F9A1" from the temp id. Obviously not a real ticket number. */
export const provisionalRef = (tempId: string): string => `OFF-${tempUuid(tempId).replace(/-/g, "").slice(0, 5).toUpperCase()}`;

/**
 * The provisional reference travels to Blink inside the ticket itself, in a field the server stores and returns on every list and
 * detail answer (the "device condition" text, up to 2000 characters). Every till then finds the ticket by it after it was sent,
 * even when this PC's local map (`repairs.refs`) was wiped by a sign-out, a store switch or the cache cleaner.
 */
export const REF_TAG_RESERVE = 20;
export const refTag = (ref: string): string => `[${ref}]`;
/** `text` with the reference line added (the text stays first, the tag is on its own line). */
export const withRefTag = (text: string | null | undefined, ref: string): string => {
  const t = (text ?? "").trim();
  return t ? `${t}\n${refTag(ref)}` : refTag(ref);
};
/** The provisional reference written in a ticket's text, if any ("OFF-3F9A1"). */
export const refFromText = (...texts: (string | null | undefined)[]): string | null => {
  for (const t of texts) {
    const m = /\[(OFF-[0-9A-F]{5})\]/.exec(t ?? "");
    if (m) return m[1];
  }
  return null;
};

/** Letters and digits only, upper case: what a scanner / the keyboard may have typed ("off-3f9a1" -> "OFF3F9A1"). */
export const normalizeRef = (value: string): string => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const looksLikeProvisional = (value: string): boolean => /^OFF[0-9A-F]{5}$/.test(normalizeRef(value));

/** What a ticket is called on screen: its real number, or the provisional reference. */
export const ticketLabel = (job: { ticketNumber: number | null; ticketRef?: string | null }): string =>
  job.ticketNumber ? formatTicket(job.ticketNumber) : (job.ticketRef ?? "OFF-?");
export const isProvisional = (job: { ticketNumber: number | null }): boolean => !job.ticketNumber;

const reverse = (s: string): string => [...s].reverse().join("");

/**
 * The local map from a provisional reference to the ticket id, so a ticket is found by its reference before AND after it was sent.
 * Two entries per ticket: `r:<REF>` -> id, and `t:<temp id reversed>` -> id (reversed so the temp id inside the KEY survives the
 * swap to the real id: the value becomes the real id, which lets a page opened on the temp URL find the real ticket).
 */
export const refEntries = (tempId: string): Record<string, string> => ({ [`r:${normalizeRef(provisionalRef(tempId))}`]: tempId, [`t:${reverse(tempId)}`]: tempId });
export const refPatch = (tempId: string) => ({ key: REPAIRS_REFS_KEY, op: "merge" as const, fields: refEntries(tempId) });
/** The real id a temp id became (after its create was applied), or null. */
export const resolveTempId = (refs: Record<string, string> | null | undefined, tempId: string): string | null => {
  const v = refs?.[`t:${reverse(tempId)}`];
  return v && v !== tempId ? v : null;
};

/**
 * What a typed or scanned search means: a ticket number (`R-0042`, `42`), and/or a provisional reference ("OFF-3F9A1"), resolved
 * through the local map to a ticket id (works after the ticket got its real number).
 */
export function ticketQuery(q: string, refs: Record<string, string> | null | undefined, parseNumber: (q: string) => number | null): { number: number | null; ref: string | null; id: string | null } {
  const norm = normalizeRef(q);
  const isRef = looksLikeProvisional(q);
  return { number: isRef ? null : parseNumber(q), ref: isRef ? norm : null, id: isRef ? (refs?.[`r:${norm}`] ?? null) : null };
}
export const matchesTicketQuery = (job: { id: string; ticketNumber: number | null; ticketRef?: string | null }, tq: { number: number | null; ref: string | null; id: string | null }): boolean =>
  (tq.number !== null && job.ticketNumber === tq.number) || (tq.ref !== null && !!job.ticketRef && normalizeRef(job.ticketRef) === tq.ref) || (tq.id !== null && job.id === tq.id);

// ─── Trimming the list ───

const approxBytes = (row: unknown): number => JSON.stringify(row).length;

/** Newest first by creation. */
const byNewest = (a: { createdAt: string }, b: { createdAt: string }) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0);

/**
 * The stored copy of the list: EVERY open ticket (staff work on these all day), plus the newest closed ones up to `closedKeep`
 * and while the whole stays under `budget` bytes. Filters, tabs and search run on this copy. Older closed tickets need internet.
 */
export function trimList(rows: RepairListRowWire[], opts: { closedKeep?: number; budget?: number } = {}): RepairListData {
  const keep = opts.closedKeep ?? LIST_CLOSED_KEEP;
  const budget = opts.budget ?? LIST_BUDGET_BYTES;
  const open = rows.filter((r) => isOpenStatus(r.status)).sort(byNewest);
  const closed = rows.filter((r) => !isOpenStatus(r.status)).sort(byNewest);
  let used = open.reduce((sum, r) => sum + approxBytes(r) + 1, 0);
  const kept: RepairListRowWire[] = [];
  for (const r of closed) {
    if (kept.length >= keep) break;
    const size = approxBytes(r) + 1;
    if (used + size > budget) break;
    used += size;
    kept.push(r);
  }
  const all = [...open, ...kept].sort(byNewest);
  return { rows: all, trimmed: all.length < rows.length, total: rows.length };
}

/** The server's purchases answer (view model with Dates) -> the stored JSON: last PURCHASES_KEEP purchases, without the AI scan blob. */
export const toPurchasesWire = (data: PartPurchaseListData): PurchasesWire => trimPurchases(JSON.parse(JSON.stringify(data)) as PurchasesWire);

/** Last PURCHASES_KEEP purchases (newest first as the server answers), without the AI scan blob. */
export function trimPurchases(data: PurchasesWire, keep = PURCHASES_KEEP): PurchasesWire {
  return { ...data, purchases: data.purchases.slice(0, keep).map((p) => ({ ...p, scanData: undefined })) } as PurchasesWire;
}

// ─── Wire <-> view model ───

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));
const date = (v: unknown): Date | null => (v === null || v === undefined || v === "" ? null : new Date(v as string));

/** A server list item (view model with Dates) -> the stored row (only what the list shows). */
export function toListRowWire(job: RepairJobListItem): RepairListRowWire {
  const ref = refFromText(job.deviceCondition, job.reportedProblem);
  return {
    id: job.id,
    ticketNumber: job.ticketNumber,
    ...(ref ? { ticketRef: ref } : {}),
    customerName: job.customerName,
    customerPhone: job.customerPhone,
    customerId: job.customerId,
    deviceModel: job.deviceModel,
    imei: job.imei,
    reportedProblem: job.reportedProblem,
    status: job.status,
    boxNumber: job.boxNumber,
    estimatedCost: job.estimatedCost,
    finalCost: job.finalCost,
    laborCost: job.laborCost,
    discount: job.discount,
    creditAmount: job.creditAmount,
    warrantyDays: job.warrantyDays,
    warrantyOfId: job.warrantyOfId,
    readyAt: iso(job.readyAt),
    notifiedAt: iso(job.notifiedAt),
    collectedAt: iso(job.collectedAt),
    dueDate: iso(job.dueDate),
    createdAt: iso(job.createdAt) as string,
    updatedAt: iso(job.updatedAt) as string,
    parts: job.parts.map((p) => ({ quantity: p.quantity, unitCost: p.unitCost, unitPrice: p.unitPrice })),
    payments: job.payments.map((p) => ({ kind: p.kind, amount: p.amount })),
  };
}

/** The list the page fetches, stored trimmed. */
export const toListData = (jobs: RepairJobListItem[]): RepairListData => trimList(jobs.map(toListRowWire));

/** A stored row -> the view model the list components use (Dates, totals, warranty). */
export function hydrateListRow(row: RepairListRowWire): RepairJobListItem {
  const parts = row.parts ?? [];
  const payments = row.payments ?? [];
  const base = {
    ...row,
    ticketNumber: row.ticketNumber ?? 0,
    ticketRef: row.ticketRef ?? null,
    notes: null,
    deviceCondition: null,
    accessories: null,
    readyAt: date(row.readyAt),
    notifiedAt: date(row.notifiedAt),
    collectedAt: date(row.collectedAt),
    dueDate: date(row.dueDate),
    createdAt: new Date(row.createdAt),
    updatedAt: new Date(row.updatedAt),
    paidAmount: 0,
  };
  return { ...base, parts, payments, totals: computeRepairTotals({ ...base, parts, payments }), warranty: warrantyStatus(base) } as RepairJobListItem;
}

/** A server ticket (view model with Dates) -> the stored JSON (no derived totals / warranty). */
export function toDetailWire(job: RepairJobDetail): RepairDetailWire {
  const { totals: _totals, warranty: _warranty, ...rest } = job;
  void _totals;
  void _warranty;
  return JSON.parse(JSON.stringify(rest)) as RepairDetailWire;
}

/** A stored ticket -> the view model the detail components use. */
export function hydrateDetail(wire: RepairDetailWire): RepairJobDetail {
  const parts = (wire.parts ?? []).map((p) => ({ ...p, createdAt: new Date(p.createdAt) }));
  const payments = (wire.payments ?? []).map((p) => ({ ...p, createdAt: new Date(p.createdAt) }));
  const row = {
    ...wire,
    ticketNumber: wire.ticketNumber ?? 0,
    ticketRef: wire.ticketRef ?? null,
    readyAt: date(wire.readyAt),
    notifiedAt: date(wire.notifiedAt),
    collectedAt: date(wire.collectedAt),
    dueDate: date(wire.dueDate),
    createdAt: new Date(wire.createdAt),
    updatedAt: new Date(wire.updatedAt),
    events: (wire.events ?? []).map((e) => ({ ...e, createdAt: new Date(e.createdAt) })),
    parts,
    payments,
    warrantyOf: wire.warrantyOf ?? null,
    warrantyReturns: (wire.warrantyReturns ?? []).map((r) => ({ ...r, createdAt: new Date(r.createdAt) })),
    customer: wire.customer ?? null,
  };
  return { ...row, totals: computeRepairTotals({ ...row, parts, payments }), warranty: warrantyStatus(row) } as unknown as RepairJobDetail;
}

/**
 * A ticket the list knows but whose detail was never saved on this PC: shown from the list row with what the row carries (the
 * customer, device, money, status), flagged `partial` (no part names, no history, no passcode; editing the ticket needs internet).
 */
export function partialDetailFromRow(row: RepairListRowWire): RepairDetailWire {
  return {
    id: row.id,
    ticketNumber: row.ticketNumber,
    ticketRef: row.ticketRef ?? null,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    customerId: row.customerId,
    deviceModel: row.deviceModel,
    imei: row.imei,
    reportedProblem: row.reportedProblem,
    notes: null,
    status: row.status,
    estimatedCost: row.estimatedCost,
    finalCost: row.finalCost,
    boxNumber: row.boxNumber,
    deviceCondition: null,
    accessories: null,
    laborCost: row.laborCost,
    discount: row.discount,
    readyAt: row.readyAt,
    notifiedAt: row.notifiedAt,
    collectedAt: row.collectedAt,
    creditAmount: row.creditAmount,
    dueDate: row.dueDate,
    warrantyDays: row.warrantyDays,
    warrantyOfId: row.warrantyOfId,
    paidAmount: 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    passcode: null,
    customer: null,
    events: [],
    parts: row.parts.map((p, i) => ({
      id: `${row.id}:part:${i}`,
      jobId: row.id,
      description: "",
      quantity: p.quantity,
      unitCost: p.unitCost,
      unitPrice: p.unitPrice,
      productId: null,
      purchaseItemId: null,
      createdAt: row.createdAt,
      purchaseItem: null,
    })),
    payments: row.payments.map((p, i) => ({ id: `${row.id}:pay:${i}`, jobId: row.id, kind: p.kind, amount: p.amount, method: "CASH", createdAt: row.createdAt, cashier: null })),
    warrantyOf: null,
    warrantyReturns: [],
    partial: true,
  } as RepairDetailWire;
}

/** The list row of a ticket (what a patch to the list has to carry), from its stored detail. */
export function listRowFromDetail(d: RepairDetailWire): RepairListRowWire {
  return {
    id: d.id,
    ticketNumber: d.ticketNumber,
    ticketRef: d.ticketRef ?? null,
    customerName: d.customerName,
    customerPhone: d.customerPhone,
    customerId: d.customerId,
    deviceModel: d.deviceModel,
    imei: d.imei,
    reportedProblem: d.reportedProblem,
    status: d.status,
    boxNumber: d.boxNumber,
    estimatedCost: d.estimatedCost,
    finalCost: d.finalCost,
    laborCost: d.laborCost,
    discount: d.discount,
    creditAmount: d.creditAmount,
    warrantyDays: d.warrantyDays,
    warrantyOfId: d.warrantyOfId,
    readyAt: d.readyAt ? String(d.readyAt) : null,
    notifiedAt: d.notifiedAt ? String(d.notifiedAt) : null,
    collectedAt: d.collectedAt ? String(d.collectedAt) : null,
    dueDate: d.dueDate ? String(d.dueDate) : null,
    createdAt: String(d.createdAt),
    updatedAt: String(d.updatedAt),
    parts: d.parts.map((p) => ({ quantity: p.quantity, unitCost: p.unitCost, unitPrice: p.unitPrice })),
    payments: d.payments.map((p) => ({ kind: p.kind, amount: p.amount })),
  };
}

export type { PartPurchaseRow };
