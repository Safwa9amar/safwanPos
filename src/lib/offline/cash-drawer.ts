import { getMeta, setMeta, type PosLocalDb } from "@/lib/offline/db";
import { refundCashOf, summarizeSession, type CashMovement, type CashSession, type CashSummary, type DrawerSale } from "@/lib/cash-session";
import { roundMoney } from "@/lib/money";
import type { LocalSale } from "@/lib/offline/types";

/**
 * The drawer of THIS till, kept on this PC (the Dexie `meta` table, one key per till; the database itself is per store). Every change is also
 * sent to Blink through `queueApiCall` (see `use-cash-drawer.ts`), so the copy here is what the till works from, offline included.
 */
export interface DrawerState {
  session: CashSession;
  movements: CashMovement[];
  /** Cash handed back at this till for returned items while this session is open (the return id keeps a retry from counting twice). */
  refunds?: DrawerRefund[];
}

export interface DrawerRefund {
  id: string;
  at: string;
  amount: number;
}

export const drawerKey = (deviceId: string): string => `cashDrawer:${deviceId}`;

export const getDrawerState = async (db: PosLocalDb, deviceId: string): Promise<DrawerState | null> => (await getMeta<DrawerState | null>(db, drawerKey(deviceId))) ?? null;
export const setDrawerState = (db: PosLocalDb, deviceId: string, state: DrawerState): Promise<void> => setMeta(db, drawerKey(deviceId), state);
export const clearDrawerState = async (db: PosLocalDb, deviceId: string): Promise<void> => {
  await db.meta.delete(drawerKey(deviceId));
};

/** A return made at this till handed cash back: the open drawer (if any) remembers it. Nothing happens when no drawer is open. */
export async function addDrawerRefund(db: PosLocalDb, deviceId: string, refund: DrawerRefund): Promise<boolean> {
  if (!(refund.amount > 0)) return false;
  const state = await getDrawerState(db, deviceId);
  if (!state || state.session.closed_at) return false;
  const refunds = state.refunds ?? [];
  if (refunds.some((r) => r.id === refund.id)) return false;
  await setDrawerState(db, deviceId, { ...state, refunds: [...refunds, refund] });
  return true;
}

/** A local sale reduced to what the drawer needs. */
export function toDrawerSale(s: LocalSale): DrawerSale {
  const total = roundMoney(s.totalAmount - s.discount);
  return {
    at: s.saleDate,
    paymentType: s.paymentType,
    total,
    amountPaid: s.amountPaid,
    cancelledAt: s.cancellation?.at ?? null,
    refundCash: s.cancellation ? refundCashOf({ paymentType: s.paymentType, total, amountPaid: s.amountPaid, debt: s.debt, balanceReduced: s.cancellation.balanceReduced }) : 0,
  };
}

/** How far back before the drawer opened a sale is still looked at (a sale cancelled during the session hands cash back). */
const LOOKBACK_MS = 30 * 86_400_000;

/**
 * The drawer's summary from this PC's data since the session opened: the sales made on this till (`db.sales` holds only this till's own),
 * the customer debt payments of the store (see report: they cannot be told apart by till), and the session's own cash in / out.
 */
export async function summaryFromDb(db: PosLocalDb, state: DrawerState, until?: Date): Promise<CashSummary> {
  const opened = new Date(state.session.opened_at);
  const since = new Date(opened.getTime() - LOOKBACK_MS);
  const [sales, payments] = await Promise.all([
    db.sales.where("saleDate").aboveOrEqual(since).toArray(),
    db.customerPayments.filter((p) => p.kind === "payment" && !p.voided_at && p.payment_date >= state.session.opened_at).toArray(),
  ]);
  return summarizeSession({
    openedAt: state.session.opened_at,
    openingFloat: state.session.opening_float,
    sales: sales.map(toDrawerSale),
    payments: payments.map((p) => ({ at: p.payment_date, amount: p.amount })),
    movements: state.movements,
    returnRefunds: state.refunds ?? [],
    until,
  });
}

/** This till's identity for the report: the device row the sync keeps in `meta` (code and name), when known. */
export async function tillLabel(db: PosLocalDb): Promise<{ code: number | null; name: string | null }> {
  const d = await getMeta<{ code?: number; name?: string }>(db, "device");
  return { code: typeof d?.code === "number" ? d.code : null, name: d?.name ?? null };
}
