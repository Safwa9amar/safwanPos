"use server";

import { codeOf } from "@/lib/blink/error-code";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { requirePosRole } from "@/lib/blink/session";
import { actionError } from "@/lib/blink/suppliers-api";
import type {
  FlexyBalance,
  FlexyCatalog,
  FlexyOrder,
  FlexyOrdersPage,
  FlexyStatus,
  FlexyKind,
} from "@/lib/blink/types/flexy";

/**
 * Flexy (airtime) + cards — blink-server `/pos/flexy/*`. Owner / manager / cashier sell; refreshing an order
 * and revealing a card key are owner / manager (the server enforces every gate again).
 */

const FALLBACK = "Something went wrong. Please try again.";

export type FlexyResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

function fail(e: unknown): { ok: false; error: string; code?: string } {
  const error = actionError(e, FALLBACK);
  return { ok: false, error, code: codeOf(e) };
}

async function till() {
  return requirePosRole("owner", "manager", "cashier");
}
async function manager() {
  return requirePosRole("owner", "manager");
}

export interface FlexyOverview {
  balance: FlexyBalance;
  catalog: FlexyCatalog;
}

/** Balance + catalog in one go. `code: "flexy_unavailable"` = the server has Flexy switched off. */
export async function getFlexyOverview(): Promise<FlexyResult<FlexyOverview>> {
  try {
    await till();
    const [balance, catalog] = await Promise.all([
      blinkFetch<FlexyBalance>("/pos/flexy/balance"),
      blinkFetch<FlexyCatalog>("/pos/flexy/catalog"),
    ]);
    return { ok: true, data: { balance, catalog } };
  } catch (e) {
    return fail(e);
  }
}

export async function getFlexyBalance(): Promise<FlexyResult<FlexyBalance>> {
  try {
    await till();
    return { ok: true, data: await blinkFetch<FlexyBalance>("/pos/flexy/balance") };
  } catch (e) {
    return fail(e);
  }
}

export interface SendTopupInput {
  operator: string;
  phone: string;
  value?: number;
  mode_id?: number;
  customer_name?: string;
  idempotency_key: string;
}

export async function sendTopup(input: SendTopupInput): Promise<FlexyResult<{ order: FlexyOrder; balance: FlexyBalance }>> {
  try {
    await till();
    const r = await blinkFetch<{ order: FlexyOrder; balance: FlexyBalance }>("/pos/flexy/topups", { method: "POST", body: input });
    return { ok: true, data: r };
  } catch (e) {
    return fail(e);
  }
}

export async function buyCards(input: {
  voucher_id: number;
  quantity: number;
  customer_name?: string;
  idempotency_key: string;
}): Promise<FlexyResult<{ orders: FlexyOrder[]; balance: FlexyBalance }>> {
  try {
    await till();
    const r = await blinkFetch<{ orders: FlexyOrder[]; balance: FlexyBalance }>("/pos/flexy/vouchers", { method: "POST", body: input });
    return { ok: true, data: r };
  } catch (e) {
    return fail(e);
  }
}

/** The live status screen polls this (the server re-checks Chargily once an order is > 2 min old). */
export async function getFlexyOrder(id: string): Promise<FlexyResult<FlexyOrder>> {
  try {
    await till();
    return { ok: true, data: await blinkFetch<FlexyOrder>(`/pos/flexy/orders/${encodeURIComponent(id)}`) };
  } catch (e) {
    return fail(e);
  }
}

export interface OrdersFilter {
  page?: number;
  status?: FlexyStatus | "";
  kind?: FlexyKind | "";
  from?: string;
  to?: string;
}

export async function listFlexyOrders(f: OrdersFilter = {}): Promise<FlexyResult<FlexyOrdersPage>> {
  try {
    await till();
    const data = await blinkFetch<FlexyOrdersPage>("/pos/flexy/orders", {
      query: { page: f.page ?? 1, page_size: 30, status: f.status || undefined, kind: f.kind || undefined, from: f.from, to: f.to },
    });
    return { ok: true, data };
  } catch (e) {
    return fail(e);
  }
}

export async function refreshFlexyOrder(id: string): Promise<FlexyResult<FlexyOrder>> {
  try {
    await manager();
    return { ok: true, data: await blinkFetch<FlexyOrder>(`/pos/flexy/orders/${encodeURIComponent(id)}/refresh`, { method: "POST" }) };
  } catch (e) {
    return fail(e);
  }
}

/** The card key, in clear. Owner / manager only; the server audits every reveal. */
export async function revealFlexyKey(id: string): Promise<FlexyResult<{ voucher_key: string; voucher_serial: string | null }>> {
  try {
    await manager();
    return { ok: true, data: await blinkFetch(`/pos/flexy/orders/${encodeURIComponent(id)}/reveal`, { method: "POST" }) };
  } catch (e) {
    return fail(e);
  }
}
