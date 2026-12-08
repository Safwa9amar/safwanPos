"use server";

import { codeOf } from "@/lib/blink/error-code";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { apiMessage } from "@/lib/blink/finance";
import { AuthError, getSession, requirePermission } from "@/lib/blink/session";
import type { CashMovement, CashSession, CashSessionRow, CashSummary } from "@/lib/cash-session";

/**
 * The cash drawer API (`/pos/cash/*`). The writes are what the till sends when online (`direct` of `queueApiCall`) and what the
 * server replays through `api.call` when the till was offline; every id is made on the till, so a repeat is harmless.
 */

type Result<T> = ({ error?: undefined; code?: undefined } & T) | { error: string; code?: string };

const notSignedIn = { error: "You are not signed in." } as const;

/** `session` is the server's open session of this till when it answered `session_open`. */
export type OpenResult = { session?: CashSession; error?: string; code?: string };

export async function openCashSession(body: { id: string; device_id: string | null; opened_at: string; opening_float: number; note?: string }): Promise<OpenResult> {
  if (!(await getSession())) return notSignedIn;
  try {
    await requirePermission("cash_drawer");
    const out = await blinkFetch<{ session: CashSession }>("/pos/cash/sessions", { method: "POST", body });
    return { session: out.session };
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message, code: "forbidden" };
    if (error instanceof BlinkApiError && error.code === "session_open") {
      const existing = (error.body as { session?: CashSession } | undefined)?.session;
      return { error: error.message, code: "session_open", ...(existing ? { session: existing } : {}) };
    }
    return { error: apiMessage(error, "Could not open the drawer."), code: codeOf(error) };
  }
}

export async function closeCashSession(id: string, body: { closed_at: string; counted_cash: number; expected_cash: number; summary: CashSummary; note?: string }): Promise<Result<{ session: CashSession }>> {
  if (!(await getSession())) return notSignedIn;
  try {
    await requirePermission("cash_drawer");
    const out = await blinkFetch<{ session: CashSession }>(`/pos/cash/sessions/${encodeURIComponent(id)}/close`, { method: "POST", body });
    return { session: out.session };
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message, code: "forbidden" };
    return { error: apiMessage(error, "Could not close the drawer."), code: codeOf(error) };
  }
}

export async function addCashMovement(body: { id: string; session_id: string; kind: "in" | "out"; amount: number; reason: string; note?: string; created_at: string }): Promise<Result<{ movement: CashMovement }>> {
  if (!(await getSession())) return notSignedIn;
  try {
    await requirePermission("cash_drawer");
    const out = await blinkFetch<{ movement: CashMovement }>("/pos/cash/movements", { method: "POST", body });
    return { movement: out.movement };
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message, code: "forbidden" };
    return { error: apiMessage(error, "Could not save the cash movement."), code: codeOf(error) };
  }
}

/** `GET /pos/cash/sessions/current`: the open session of a till (a session opened before a browser data wipe is picked up from here). */
export async function getCurrentCashSession(deviceId: string): Promise<Result<{ session: CashSession | null; movements: CashMovement[] }>> {
  if (!(await getSession())) return notSignedIn;
  try {
    const out = await blinkFetch<{ session: CashSession | null; movements: CashMovement[] }>("/pos/cash/sessions/current", { query: { device_id: deviceId } });
    return { session: out.session ?? null, movements: out.movements ?? [] };
  } catch (error) {
    return { error: apiMessage(error, "Could not read the drawer."), code: codeOf(error) };
  }
}

/** `GET /pos/cash/sessions`: the history, newest first. Owner and manager. */
export async function listCashSessions(query: { limit?: number; before?: string } = {}): Promise<Result<{ sessions: CashSessionRow[] }>> {
  if (!(await getSession())) return notSignedIn;
  try {
    await requirePermission("cash_history");
    const out = await blinkFetch<{ sessions: CashSessionRow[] }>("/pos/cash/sessions", { query: { limit: query.limit, before: query.before } });
    return { sessions: out.sessions ?? [] };
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message, code: "forbidden" };
    return { error: apiMessage(error, "Could not load the cash sessions."), code: codeOf(error) };
  }
}

/** `GET /pos/cash/sessions/{id}`: one session with its movements. Owner and manager. */
export async function getCashSession(id: string): Promise<Result<{ session: CashSession; movements: CashMovement[] }>> {
  if (!(await getSession())) return notSignedIn;
  try {
    await requirePermission("cash_history");
    const out = await blinkFetch<{ session: CashSession; movements: CashMovement[] }>(`/pos/cash/sessions/${encodeURIComponent(id)}`);
    return { session: out.session, movements: out.movements ?? [] };
  } catch (error) {
    if (error instanceof AuthError) return { error: error.message, code: "forbidden" };
    return { error: apiMessage(error, "Could not load the cash session."), code: codeOf(error) };
  }
}
