"use client";

import { trackFeature } from "@/lib/usage";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";

import { addCashMovement, closeCashSession, getCurrentCashSession, openCashSession } from "@/app/cash-sessions/actions";
import { useAuth } from "@/context/auth-context";
import { useSync } from "@/context/sync-context";
import { useQueueApiCall } from "@/hooks/use-queue-api-call";
import { useTranslation } from "@/hooks/use-translation";
import { cashDifference, type CashMovement, type CashMovementKind, type CashReason, type CashSession, type CashSummary } from "@/lib/cash-session";
import { clearDrawerState, drawerKey, getDrawerState, setDrawerState, summaryFromDb, tillLabel, type DrawerState } from "@/lib/offline/cash-drawer";
import { roundMoney } from "@/lib/money";
import { useDeviceId } from "@/hooks/use-device-id";

export type DrawerDialog = null | "open" | "in" | "out" | "close";

export type DrawerResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** What the end-of-day report shows after closing: the stored session plus the till it came from. */
export interface ClosedReport {
  session: CashSession;
  summary: CashSummary;
  movements: CashMovement[];
  till: { code: number | null; name: string | null };
}

/**
 * The drawer of this till: the open session and its cash in / out live on this PC and every change is sent to Blink with `queueApiCall`
 * (sent at once when online, kept and sent later when offline). `dialog` is which drawer dialog is showing (the chip and the "open the drawer
 * first" prompt of the till both drive it).
 */
export function useCashDrawer() {
  const { db, state: syncState } = useSync();
  const { user } = useAuth();
  const { t } = useTranslation();
  const queueApiCall = useQueueApiCall();
  const [dialog, setDialog] = useState<DrawerDialog>(null);
  const online = syncState.connectivity !== "offline" && !(typeof navigator !== "undefined" && navigator.onLine === false);

  const deviceId = useDeviceId(db);
  // `undefined` while reading; `null` = no open drawer on this till.
  const state = useLiveQuery(async () => (db && deviceId ? await getDrawerState(db, deviceId) : null), [db, deviceId]);
  const loaded = !!db && !!deviceId && state !== undefined;
  const session = state?.session ?? null;
  const movementCount = state?.movements.length ?? 0;

  // What should be in the drawer now, from this PC's sales (re-read when a sale is made or a movement added).
  const expected = useLiveQuery(
    async () => {
      if (!db || !deviceId) return null;
      const current = await getDrawerState(db, deviceId);
      return current ? (await summaryFromDb(db, current)).expected_cash : null;
    },
    [db, deviceId, session?.id, movementCount]
  );

  // A session opened on this till before a browser data wipe: ask Blink once per connection.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    if (!db || !deviceId || !online || state !== null || asked.current === deviceId) return;
    asked.current = deviceId;
    void (async () => {
      const res = await getCurrentCashSession(deviceId);
      if (res.error !== undefined || !res.session || res.session.closed_at) return;
      if (await getDrawerState(db, deviceId)) return;
      await setDrawerState(db, deviceId, { session: res.session, movements: res.movements });
    })();
  }, [db, deviceId, online, state]);

  const author = user?.name || user?.ownerName || t("roles.owner");
  const reasonOf = useCallback((error: string, code?: string): string => (code === "forbidden" ? t("cash.error.forbidden") : error || t("errors.unknown")), [t]);

  const open = useCallback(
    async (input: { openingFloat: number; note?: string }): Promise<DrawerResult<{ adopted: boolean }>> => {
      if (!db || !deviceId) return { ok: false, error: t("pos.tillNotReady") };
      if (await getDrawerState(db, deviceId)) return { ok: false, error: t("cash.error.alreadyOpen") };
      const id = crypto.randomUUID();
      const opened: CashSession = {
        id,
        device_id: deviceId,
        opened_at: new Date().toISOString(),
        opened_by_name: author,
        opening_float: roundMoney(input.openingFloat),
        open_note: input.note?.trim() || null,
      };
      const body = { id, device_id: deviceId, opened_at: opened.opened_at, opening_float: opened.opening_float, ...(opened.open_note ? { note: opened.open_note } : {}) };
      await setDrawerState(db, deviceId, { session: opened, movements: [] });
      const found: { session: CashSession | null } = { session: null };
      const res = await queueApiCall({
        method: "POST",
        path: "/pos/cash/sessions",
        body,
        label: { key: "cash.sync.open" },
        minRole: "all",
        direct: async () => {
          const r = await openCashSession(body);
          // The server already has an open session for this till: it becomes this till's drawer.
          if (r.code === "session_open" && r.session) found.session = r.session;
          return r;
        },
      });
      if (res.status === "failed") {
        if (found.session) {
          const current = await getCurrentCashSession(deviceId);
          await setDrawerState(db, deviceId, { session: found.session, movements: current.error !== undefined ? [] : current.movements });
          return { ok: true, adopted: true };
        }
        await clearDrawerState(db, deviceId);
        return { ok: false, error: reasonOf(res.error, res.code) };
      }
      trackFeature("cash_drawer.open");
      return { ok: true, adopted: false };
    },
    [db, deviceId, queueApiCall, author, t, reasonOf]
  );

  const addMovement = useCallback(
    async (input: { kind: CashMovementKind; amount: number; reason: CashReason; note?: string }): Promise<DrawerResult> => {
      if (!db || !deviceId) return { ok: false, error: t("pos.tillNotReady") };
      const current = await getDrawerState(db, deviceId);
      if (!current) return { ok: false, error: t("cash.error.notOpen") };
      const movement: CashMovement = {
        id: crypto.randomUUID(),
        session_id: current.session.id,
        kind: input.kind,
        amount: roundMoney(input.amount),
        reason: input.reason,
        note: input.note?.trim() || null,
        staff_name: author,
        created_at: new Date().toISOString(),
      };
      await setDrawerState(db, deviceId, { ...current, movements: [...current.movements, movement] });
      const body = { id: movement.id, session_id: movement.session_id, kind: movement.kind, amount: movement.amount, reason: movement.reason, ...(movement.note ? { note: movement.note } : {}), created_at: movement.created_at };
      const res = await queueApiCall({
        method: "POST",
        path: "/pos/cash/movements",
        body,
        label: { key: input.kind === "in" ? "cash.sync.in" : "cash.sync.out", params: { amount: movement.amount } },
        minRole: "all",
        direct: () => addCashMovement(body),
      });
      if (res.status === "failed") {
        const latest = await getDrawerState(db, deviceId);
        // The server closed this drawer meanwhile (another PC): it is not open any more.
        if (res.code === "session_closed" || res.code === "session_not_found") await clearDrawerState(db, deviceId);
        else if (latest) await setDrawerState(db, deviceId, { ...latest, movements: latest.movements.filter((m) => m.id !== movement.id) });
        return { ok: false, error: reasonOf(res.error, res.code) };
      }
      return { ok: true };
    },
    [db, deviceId, queueApiCall, author, t, reasonOf]
  );

  /** The figures right now, for the close dialog (computed again when confirming). */
  const summaryNow = useCallback(async (): Promise<CashSummary | null> => {
    if (!db || !deviceId) return null;
    const current = await getDrawerState(db, deviceId);
    return current ? summaryFromDb(db, current) : null;
  }, [db, deviceId]);

  const close = useCallback(
    async (input: { countedCash: number; note?: string }): Promise<DrawerResult<{ report: ClosedReport }>> => {
      if (!db || !deviceId) return { ok: false, error: t("pos.tillNotReady") };
      const current = await getDrawerState(db, deviceId);
      if (!current) return { ok: false, error: t("cash.error.notOpen") };
      const closedAt = new Date();
      // Computed at this moment, from what this PC knows: this is what Blink stores.
      const summary = await summaryFromDb(db, current, closedAt);
      const counted = roundMoney(input.countedCash);
      const note = input.note?.trim() || undefined;
      const body = { closed_at: closedAt.toISOString(), counted_cash: counted, expected_cash: summary.expected_cash, summary, ...(note ? { note } : {}) };
      const res = await queueApiCall({
        method: "POST",
        path: `/pos/cash/sessions/${current.session.id}/close`,
        body,
        label: { key: "cash.sync.close" },
        minRole: "all",
        direct: () => closeCashSession(current.session.id, body),
      });
      if (res.status === "failed") return { ok: false, error: reasonOf(res.error, res.code) };
      const stored = res.status === "done" ? ((res.result as { session?: CashSession } | null)?.session ?? null) : null;
      const session: CashSession = {
        ...current.session,
        ...(stored ?? {}),
        closed_at: stored?.closed_at ?? body.closed_at,
        closed_by_name: stored?.closed_by_name ?? author,
        counted_cash: counted,
        expected_cash: summary.expected_cash,
        difference: stored?.difference ?? cashDifference(counted, summary.expected_cash),
        summary,
        close_note: note ?? null,
      };
      await clearDrawerState(db, deviceId);
      trackFeature("cash_drawer.close");
      return { ok: true, report: { session, summary, movements: current.movements, till: await tillLabel(db) } };
    },
    [db, deviceId, queueApiCall, author, t, reasonOf]
  );

  return {
    /** The drawer state has been read (`session` null then means "closed"). */
    loaded,
    session,
    movements: state?.movements ?? [],
    /** What should be in the drawer now; null while closed or still reading. */
    expected: expected ?? null,
    dialog,
    setDialog,
    open,
    addMovement,
    close,
    summaryNow,
    /** The meta key (tests, debugging). */
    metaKey: deviceId ? drawerKey(deviceId) : null,
  };
}

export type CashDrawer = ReturnType<typeof useCashDrawer>;
export type { DrawerState };
