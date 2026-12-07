import { getCashSession, listCashSessions } from "@/app/cash-sessions/actions";
import type { CashMovement, CashSession, CashSessionRow } from "@/lib/cash-session";
import { ensureOk, snapKey } from "@/lib/offline/snapshots";

/** Snapshot keys of `/cash-sessions` (owner + manager). */
export const CASH_SESSIONS_KEY = "cash.sessions";
export const cashSessionKey = (id: string): string => snapKey("cash.session", id);

export const CASH_HISTORY_LIMIT = 100;

export const loadCashSessions = async (): Promise<CashSessionRow[]> => ensureOk(await listCashSessions({ limit: CASH_HISTORY_LIMIT })).sessions;

export interface CashSessionDetail {
  session: CashSession;
  movements: CashMovement[];
}
export const loadCashSession = async (id: string): Promise<CashSessionDetail> => {
  const { session, movements } = ensureOk(await getCashSession(id));
  return { session, movements };
};
