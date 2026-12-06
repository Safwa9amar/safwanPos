"use client";

import { useCallback, useMemo } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import {
  addRepairDeposit,
  addRepairNote,
  addRepairPart,
  collectRepair,
  createRepairJob,
  deleteRepairJob,
  markRepairNotified,
  openWarrantyJob,
  removeRepairPart,
  setRepairStatus,
  updateRepairJob,
} from "@/app/repairs/actions";
import { assignPurchaseItem, createPartPurchase, deletePartPurchase } from "@/app/repairs/purchases/actions";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import { useTranslation } from "@/hooks/use-translation";
import { isTempId, type QueueApiCallInput } from "@/lib/offline/api-call";
import {
  assignItemCall,
  collectCall,
  collectPlan,
  createPurchaseCall,
  createTicketCall,
  deleteCall,
  depositProblem,
  editProblem,
  imageTooBigToQueue,
  partProblem,
  problemText,
  deletePurchaseCall,
  deleteVerdict,
  depositCall,
  editCall,
  editVerdict,
  findPendingStore,
  intakeProblem,
  noteCall,
  notifiedCall,
  offlineCollectAllowed,
  opIdOfTmpi,
  partRemoval,
  purchaseDeleteVerdict,
  purchaseProblem,
  removePartCall,
  addPartCall,
  statusCall,
  toQueueInput,
  warrantyCall,
  type CallCtx,
  type EditValues,
  type IntakeCustomer,
  type IntakeValues,
  type PartInput,
  type PurchaseValues,
  type RepairCall,
} from "@/lib/offline/repairs-calls";
import {
  REPAIRS_LIST_KEY,
  REPAIRS_MIN_ROLE,
  REPAIRS_PREFIX,
  REPAIRS_PURCHASES_KEY,
  hydrateListRow,
  opIdOfTemp,
  repairItemKey,
  type PurchasesWire,
  type RepairDetailWire,
  type RepairListData,
} from "@/lib/offline/repairs-data";
import { cancelOfflineTicket, cancelPendingCall, ensureRefsSnapshot, pendingNewStores, pendingRepairOpIds } from "@/lib/offline/repairs-queue";
import { repairRefusalKey } from "@/lib/offline/repairs-refusals";
import { customerCreateOpOf, earlierOpsOfTicket, queueWithNeeds } from "@/lib/offline/repairs-tickets";
import { bakePatches, invalidateSnapshots, putSnapshot, readSnapshotView } from "@/lib/offline/snapshots";
import type { SnapPatch } from "@/lib/offline/snapshot-types";

/** What a write answers: saved/sent (`queued` = only saved on this PC for now), or a plain reason. `error` is already translated or the server's own text. */
export type WriteResult<T = unknown> = ({ success: true; queued: boolean } & T) | { success: false; error: string; code?: string };

const fail = (error: string): WriteResult<never> => ({ success: false, error });

/** The words for a refusal: a plain sentence in the shop's language for the codes we know, else the server's own text. */
const refusalText = (res: { error: string; code?: string }, t: (key: string, opts?: Record<string, unknown>) => string): string => {
  const key = repairRefusalKey(res.code);
  return key ? t(key) : res.error;
};

/** The ids of the repairs operations still waiting (so the page knows which lines can be taken back). */
export function usePendingRepairOpIds(): ReadonlySet<string> {
  const { db } = useSync();
  const ids = useLiveQuery(async () => (db ? await pendingRepairOpIds(db) : []), [db]);
  return useMemo(() => new Set(ids ?? []), [ids]);
}

/**
 * Every write of the repairs pages. Online with nothing waiting: the existing server action runs exactly as before. Offline (or the
 * network failed, or older repairs changes are still waiting): one `api.call` is queued with its patches, the pages show the change
 * at once, and the sync centre lists it with its label. See `repairs-calls.ts` for each call.
 */
export function useRepairWrites() {
  const queue = useQueueApiCall();
  const { db, state, syncNow } = useSync();
  const { user } = useAuth();
  const { t } = useTranslation();
  const role = user?.posRole ?? null;
  const online = state.connectivity !== "offline" && !(typeof navigator !== "undefined" && navigator.onLine === false);
  const staffName = user?.staff?.name ?? user?.name ?? null;
  const ctx = (): CallCtx => ({ now: new Date(), staffName });

  const staffId = user?.staff?.id ?? null;
  const send = useCallback(
    async <T,>(call: RepairCall, direct: () => Promise<unknown>, extra: Partial<QueueApiCallInput> = {}, mapDone?: (result: unknown) => T, needs: string[] = []): Promise<WriteResult<T>> => {
      const input = { ...toQueueInput(call, direct), ...extra };
      // With `needs` the call is queued behind those waiting changes (so one of them being refused refuses it too, instead of replaying it alone).
      const raw = needs.length ? await queueWithNeeds({ db, online, staffId, syncNow }, input, needs) : await queue(input);
      const res = raw.status === "failed" && raw.code === "offline_blocked" ? { ...raw, error: t("offline.blocked.error") } : raw;
      if (res.status === "failed") return { success: false, error: res.error, ...(res.code ? { code: res.code } : {}) };
      if (res.status === "done") return { success: true, queued: false, ...((mapDone ? mapDone(res.result) : {}) as T) };
      return { success: true, queued: true, ...((mapDone ? mapDone(undefined) : {}) as T) };
    },
    [queue, db, online, staffId, syncNow, t]
  );

  /** After an online create the optimistic temp rows are not wanted: take them out (the refetch brings the real ones). */
  const dropTemp = useCallback(
    async (patches: SnapPatch[]) => {
      if (db) await bakePatches(db, patches).catch(() => undefined);
    },
    [db]
  );

  const listRows = useCallback(async () => {
    if (!db) return new Map<string, ReturnType<typeof hydrateListRow>>();
    const view = await readSnapshotView<RepairListData>(db, REPAIRS_LIST_KEY, role);
    return new Map((view?.data.rows ?? []).map((r) => [r.id, hydrateListRow(r)]));
  }, [db, role]);

  const createTicket = useCallback(
    async (values: IntakeValues, customer: IntakeCustomer | null): Promise<WriteResult<{ jobId: string }>> => {
      const problem = intakeProblem(values);
      if (problem) return fail(problemText(problem, t));
      const opId = crypto.randomUUID();
      const call = createTicketCall(values, customer, opId, ctx());
      // A customer made on this till and not yet sent: the ticket waits for that creation (refused customer -> refused ticket, never a twin).
      const customerOp = db && values.pendingCustomerId ? await customerCreateOpOf(db, values.pendingCustomerId) : null;
      if (db) {
        await ensureRefsSnapshot(db);
        // A patch cannot make a snapshot: the new ticket's own page is stored now, under its temp id.
        await putSnapshot(db, repairItemKey(call.tempId), call.seed, { minRole: REPAIRS_MIN_ROLE });
      }
      const out = await send<{ jobId: string }>(call, () => createRepairJob(toActionIntake(values)), {}, (r) => ({ jobId: (r as { jobId?: string } | undefined)?.jobId ?? call.tempId }), customerOp ? [customerOp] : []);
      if (!out.success) {
        if (db) await db.snapshots.delete(repairItemKey(call.tempId));
      } else if (!out.queued && db) {
        await db.snapshots.delete(repairItemKey(call.tempId));
        await dropTemp([{ key: REPAIRS_LIST_KEY, at: "rows", op: "remove", id: call.tempId }, { key: REPAIRS_PURCHASES_KEY, at: "openJobs", op: "remove", id: call.tempId }]);
      }
      return out;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, send, dropTemp, t, staffName]
  );

  const editTicket = useCallback(
    async (job: RepairDetailWire, values: EditValues): Promise<WriteResult> => {
      const verdict = editVerdict(job, values);
      if (verdict === "partial") return fail(t("repairs.offline.editNeedsInternet"));
      if (verdict === "charges_closed") return fail(t("repairs.offline.chargesClosed"));
      const problem = editProblem(values);
      if (problem) return fail(problemText(problem, t));
      return send(editCall(job, values, crypto.randomUUID(), ctx()), () => updateRepairJob(job.id, values));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [send, t, staffName]
  );

  const setStatus = useCallback(
    (job: RepairDetailWire, status: string, note?: string): Promise<WriteResult> => send(statusCall(job, status, note, crypto.randomUUID(), ctx()), () => setRepairStatus(job.id, status, note)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [send, staffName]
  );

  const addNote = useCallback(
    async (job: RepairDetailWire, note: string): Promise<WriteResult> => {
      if (!note.trim()) return fail(t("repairs.offline.err.note"));
      return send(noteCall(job, note, crypto.randomUUID(), ctx()), () => addRepairNote(job.id, note));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [send, t, staffName]
  );

  const markNotified = useCallback(
    (job: RepairDetailWire): Promise<WriteResult> => send(notifiedCall(job, crypto.randomUUID(), ctx()), () => markRepairNotified(job.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [send, staffName]
  );

  const addPart = useCallback(
    async (job: RepairDetailWire, part: PartInput & { localStock?: number }): Promise<WriteResult> => {
      if (!(part.quantity > 0)) return fail(t("repairs.offline.err.quantity"));
      const problem = partProblem(part);
      if (problem) return fail(problemText(problem, t));
      if (!online && part.source === "inventory" && part.localStock !== undefined && part.quantity > part.localStock) return fail(t("repairs.offline.err.stock", { count: part.localStock, name: part.description }));
      const action = part.source === "inventory" ? { source: "inventory" as const, productId: part.productId, quantity: part.quantity, unitPrice: part.unitPrice } : { source: "manual" as const, description: part.description, quantity: part.quantity, unitCost: part.unitCost, unitPrice: part.unitPrice };
      return send(addPartCall(job, part, crypto.randomUUID(), ctx()), () => addRepairPart(job.id, action));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [send, t, online, staffName]
  );

  const removePart = useCallback(
    async (job: RepairDetailWire, partId: string, waiting: ReadonlySet<string>): Promise<WriteResult> => {
      const how = partRemoval(partId, waiting, job.partial);
      if (how === "unavailable") return fail(t("repairs.offline.err.partUnavailable"));
      if (how === "wait") return fail(t("repairs.offline.err.partWait"));
      // Fitted by a purchase that has not been sent: it cannot leave alone (the receipt and its supplier debt would go with it).
      if (how === "purchase") return fail(t("repairs.offline.err.partInPurchase"));
      if (how === "cancel") {
        const r = db ? await cancelPendingCall(db, opIdOfTmpi(partId)!) : "not_waiting";
        if (r === "cancelled") return { success: true, queued: false };
        return fail(t("repairs.offline.err.partWait"));
      }
      return send(removePartCall(job, partId, crypto.randomUUID()), () => removeRepairPart(partId));
    },
    [db, send, t]
  );

  const addDeposit = useCallback(
    async (job: RepairDetailWire, amount: number, method: "CASH" | "CARD"): Promise<WriteResult> => {
      if (!(amount > 0)) return fail(t("repairs.offline.err.amount"));
      const problem = depositProblem(amount, method);
      if (problem) return fail(problemText(problem, t));
      return send(depositCall(job, amount, method, crypto.randomUUID(), ctx()), () => addRepairDeposit(job.id, { amount, method }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [send, t, staffName]
  );

  /**
   * Hand the device back. Settled at the counter (cash or card taken, or a deposit that covers it) works offline and is queued.
   * Anything left on the customer's account needs internet AND nothing waiting before it: the server may refuse it for the credit
   * limit, and that must be answered while the customer is still at the counter.
   */
  const collect = useCallback(
    async (job: RepairDetailWire, input: { amountNow: number; method: "CASH" | "CARD"; dueDate?: string }): Promise<WriteResult<{ credit: number; refund: number }>> => {
      const plan = collectPlan(job, input.amountNow);
      const done = (r: unknown) => ({ credit: (r as { credit?: number } | undefined)?.credit ?? plan.credit, refund: (r as { refund?: number } | undefined)?.refund ?? plan.refund });
      if (!offlineCollectAllowed(plan)) {
        const waiting = db ? (await pendingRepairOpIds(db)).length : 0;
        if (!online) return fail(t("repairs.offline.creditNeedsInternet"));
        if (waiting > 0) return fail(t("repairs.offline.creditWaiting"));
        const res = await collectRepair(job.id, { amountNow: plan.paidNow, method: input.method, dueDate: input.dueDate });
        if ("error" in res && res.error) return fail(refusalText(res, t));
        if (db) await invalidateSnapshots(db, [REPAIRS_PREFIX]);
        return { success: true, queued: false, ...done(res) };
      }
      // No credit on this collection: the server is told so (`max_credit: 0`), online and queued, and a queued collection waits behind
      // every earlier waiting change of the ticket (a refused deposit or part can never leave it replayed against a different bill).
      const earlier = db ? await earlierOpsOfTicket(db, job.id, job.parts.map((p) => p.id)) : [];
      const out = await send(
        collectCall(job, plan, input.method, input.dueDate, crypto.randomUUID(), ctx()),
        () => collectRepair(job.id, { amountNow: plan.paidNow, method: input.method, maxCredit: 0 }),
        {},
        done,
        earlier
      );
      return !out.success && out.code ? fail(refusalText(out, t)) : out;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, online, send, t, staffName]
  );

  const openWarranty = useCallback(
    async (job: RepairDetailWire, problem: string): Promise<WriteResult<{ jobId: string }>> => {
      if (!problem.trim()) return fail(t("repairs.offline.err.problem"));
      const opId = crypto.randomUUID();
      const call = warrantyCall(job, problem, opId, ctx());
      if (db) {
        await ensureRefsSnapshot(db);
        await putSnapshot(db, repairItemKey(call.tempId), call.seed, { minRole: REPAIRS_MIN_ROLE });
      }
      const out = await send<{ jobId: string }>(call, () => openWarrantyJob(job.id, problem), {}, (r) => ({ jobId: (r as { jobId?: string } | undefined)?.jobId ?? call.tempId }));
      if (db && (!out.success || !out.queued)) {
        await db.snapshots.delete(repairItemKey(call.tempId));
        if (out.success) await dropTemp([{ key: REPAIRS_LIST_KEY, at: "rows", op: "remove", id: call.tempId }, { key: REPAIRS_PURCHASES_KEY, at: "openJobs", op: "remove", id: call.tempId }, { key: repairItemKey(job.id), at: "warrantyReturns", op: "remove", id: call.tempId }]);
      }
      return out;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, send, dropTemp, t, staffName]
  );

  const deleteTicket = useCallback(
    async (job: RepairDetailWire): Promise<WriteResult> => {
      if (deleteVerdict(job) === "closed") return fail(t("repairs.offline.err.deleteClosed"));
      if (isTempId(job.id) && db) {
        const r = await cancelOfflineTicket(db, job.id);
        if (r === "cancelled") return { success: true, queued: false };
        if (r === "has_dependents") return fail(t("repairs.offline.err.deleteLinked"));
        // Not waiting any more (sent meanwhile): fall through to a normal delete once the page shows the real ticket.
        return fail(t("repairs.offline.err.partWait"));
      }
      return send(deleteCall(job, crypto.randomUUID()), () => deleteRepairJob(job.id));
    },
    [db, send, t]
  );

  // ─── purchases ───

  const createPurchase = useCallback(
    async (values: PurchaseValues, stores: PurchasesWire["stores"]): Promise<WriteResult> => {
      const problem = purchaseProblem(values);
      if (problem) return fail(problemText(problem, t));
      // A receipt photo too big to keep for later is never dropped quietly: offline the save is refused with the reason.
      const photoTooBig = imageTooBigToQueue(values.image);
      if (photoTooBig && !online) return fail(t("repairs.offline.err.photoTooBig"));
      const rows = await listRows();
      const jobs: Parameters<typeof createPurchaseCall>[1]["jobs"] = {};
      for (const l of values.items) {
        const r = l.repairJobId ? rows.get(l.repairJobId) : undefined;
        if (r && l.repairJobId) jobs[l.repairJobId] = { ticketNumber: r.ticketNumber || null, ticketRef: r.ticketRef, deviceModel: r.deviceModel, parts: r.parts };
      }
      const store = values.supplierId ? stores.find((s) => s.id === values.supplierId) : undefined;
      const pendingStore = !values.supplierId && db ? findPendingStore(await pendingNewStores(db), values.newStoreName) : undefined;
      const call = createPurchaseCall(values, { supplier: store ? { id: store.id, name: store.name, balance: store.balance } : null, pendingStore, jobs }, crypto.randomUUID(), ctx());
      const out = await send<{ photoDropped?: boolean }>(call, () => createPartPurchase(toActionPurchase(values)), {}, (r) => (r === undefined && photoTooBig ? { photoDropped: true } : ({} as { photoDropped?: boolean })));
      if (out.success && !out.queued) await dropTemp([{ key: REPAIRS_PURCHASES_KEY, at: "purchases", op: "remove", id: call.tempId }]);
      return out;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, online, listRows, send, dropTemp, t, staffName]
  );

  const assignItem = useCallback(
    async (purchase: PurchasesWire["purchases"][number], item: PurchasesWire["purchases"][number]["items"][number], jobId: string, unitPrice: number): Promise<WriteResult> => {
      const rows = await listRows();
      const job = rows.get(jobId);
      if (!job) return fail(t("repairs.offline.err.jobUnknown"));
      const call = assignItemCall(purchase, item, { id: job.id, ticketNumber: job.ticketNumber || null, ticketRef: job.ticketRef, deviceModel: job.deviceModel, customerName: job.customerName, parts: job.parts }, unitPrice, crypto.randomUUID(), ctx());
      return send(call, () => assignPurchaseItem(item.id, jobId, unitPrice));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listRows, send, t, staffName]
  );

  const deletePurchase = useCallback(
    async (purchase: PurchasesWire["purchases"][number]): Promise<WriteResult> => {
      if (isTempId(purchase.id) && db) {
        const r = await cancelPendingCall(db, opIdOfTemp(purchase.id));
        if (r === "cancelled") return { success: true, queued: false };
        return fail(r === "has_dependents" ? t("repairs.offline.err.purchaseLinked") : t("repairs.offline.err.partWait"));
      }
      const rows = await listRows();
      if (purchaseDeleteVerdict(purchase, (id) => rows.get(id)?.status) === "closed") return fail(t("repairs.offline.err.purchaseClosed"));
      const jobParts: Record<string, { id: string; quantity: number; unitCost: number; unitPrice: number }[]> = {};
      for (const i of purchase.items) {
        const jid = i.repairPart?.job.id;
        if (!jid || jobParts[jid] || !db) continue;
        const view = await readSnapshotView<RepairDetailWire>(db, repairItemKey(jid), role);
        if (view) jobParts[jid] = view.data.parts;
      }
      return send(deletePurchaseCall(purchase, jobParts, crypto.randomUUID()), () => deletePartPurchase(purchase.id));
    },
    [db, listRows, send, t, role]
  );

  return { online, createTicket, editTicket, setStatus, addNote, markNotified, addPart, removePart, addDeposit, collect, openWarranty, deleteTicket, createPurchase, assignItem, deletePurchase };
}

// ─── the shapes the existing server actions take ───

const toActionIntake = (v: IntakeValues) => ({
  ...(v.customerId ? { customerId: v.customerId } : { customerName: v.customerName, customerPhone: v.customerPhone }),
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

const toActionPurchase = (v: PurchaseValues) => ({
  supplierId: v.supplierId,
  newStoreName: v.supplierId ? undefined : v.newStoreName,
  newStorePhone: v.supplierId ? undefined : v.newStorePhone,
  receiptNumber: v.receiptNumber,
  purchaseDate: v.purchaseDate,
  amountPaid: v.amountPaid,
  notes: v.notes,
  items: v.items.map((i) => ({ description: i.description, quantity: i.quantity, unitCost: i.unitCost, repairJobId: i.repairJobId, unitPrice: i.unitPrice })),
  image: v.image,
  scanData: v.scanData,
});
