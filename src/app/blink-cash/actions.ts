"use server";

import { codeOf, genericErrorMessage } from "@/lib/blink/error-code";
import { isRedirectError } from "next/dist/client/components/redirect-error";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { AuthError, getPosSession, requireSession } from "@/lib/blink/session";
import {
  MAX_TRANSACTION_AMOUNT,
  classifyPayError,
  isGatewayMethodId,
  toDuesOverview,
  type ApiDues,
  type ApiPayDuesResponse,
  type ApiPayment,
  type ApiPaymentMethod,
  type DuesOverview,
  type PayFailure,
} from "@/lib/blink/types/money";

/**
 * Blink Cash & dues — the SAME merchant endpoints the Blink app calls
 * (`GET /merchant/dues`, `POST /merchant/dues/pay`, `/payments/*`). Owner
 * only: staff never reach them (the server's gateway enforces it too).
 */

const FALLBACK = "Something went wrong. Please try again.";

async function requireOwner() {
  const session = await requireSession();
  if (session.posRole !== "owner") {
    throw new AuthError("Only the store owner can manage Blink Cash.", 403);
  }
  return session;
}

/** Whether the current till session is the owner (pages redirect others away). */
export async function isOwnerSession(): Promise<boolean> {
  return (await getPosSession())?.posRole === "owner";
}

export type MoneyResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

function fail(e: unknown): { ok: false; error: string; code?: string } {
  if (isRedirectError(e)) throw e; // 401 / locked till
  if (!(e instanceof BlinkApiError)) console.error(e);
  // Never the server's own text: a generic message by code / status (the screens show their own translated copy).
  return { ok: false, error: genericErrorMessage(e, FALLBACK), code: codeOf(e) };
}

export async function getDues(): Promise<MoneyResult<DuesOverview>> {
  try {
    await requireOwner();
    const res = await blinkFetch<ApiDues>("/merchant/dues");
    return { ok: true, data: toDuesOverview(res) };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Enabled online gateways. An empty list means "none enabled"; a failure is `{ ok: false }` (the caller must not take it for
 * "none enabled", nor save it as a good snapshot).
 */
export async function getOnlineMethods(): Promise<MoneyResult<ApiPaymentMethod[]>> {
  try {
    await requireOwner();
    const res = await blinkFetch<{ methods: ApiPaymentMethod[] }>("/payments/methods");
    return { ok: true, data: Array.isArray(res.methods) ? res.methods : [] };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Manual dues methods (`GET /blink-cash/settings` → `dues_payment_methods`), as the app reads them.
 * `null` when the call fails: the pay page then falls back to the server defaults.
 */
export async function getManualMethods(): Promise<{ id: string; label: string }[] | null> {
  try {
    await requireOwner();
    const res = await blinkFetch<{
      settings?: { dues_payment_methods?: { id: string; label: string }[] };
    }>("/blink-cash/settings");
    const list = res.settings?.dues_payment_methods;
    return Array.isArray(list) ? list.filter((m) => m && m.id && m.label) : null;
  } catch (e) {
    if (isRedirectError(e)) throw e;
    return null;
  }
}

export interface PayDuesInput {
  amount: number;
  method: string;
  pin: string;
  storeId?: string | null;
  /** Idempotency key of this attempt: a repeat with the same value returns the first answer instead of paying twice. */
  clientRef: string;
  locale?: "ar" | "fr" | "en";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether the input is something the server could accept (checked here so nothing odd is forwarded). */
function validPayInput(i: PayDuesInput): boolean {
  if (!i || typeof i !== "object") return false;
  const { amount } = i;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || amount > MAX_TRANSACTION_AMOUNT) return false;
  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) return false;
  if (typeof i.method !== "string" || i.method.trim() === "" || i.method.length > 64) return false;
  if (typeof i.pin !== "string" || !/^\d{4,6}$/.test(i.pin)) return false;
  if (typeof i.clientRef !== "string" || !UUID.test(i.clientRef)) return false;
  if (i.storeId != null && (typeof i.storeId !== "string" || !UUID.test(i.storeId))) return false;
  return true;
}

export type PayDuesResult =
  | {
      ok: true;
      /** Manual method: a pending request, awaiting Blink finance. */
      kind: "manual";
      paymentId: string;
      amount: number;
      storeName: string | null;
      createdAt: string;
      awaitingConfirmation: boolean;
    }
  | { ok: true; kind: "online"; paymentId: string; checkoutUrl: string }
  | ({ ok: false } & PayFailure);

/** Pay dues. The server verifies the owner PIN, the amount and the method. */
export async function payDues(input: PayDuesInput): Promise<PayDuesResult> {
  if (!validPayInput(input)) return { ok: false, reason: "invalid_input" };
  try {
    await requireOwner();
    const res = await blinkFetch<ApiPayDuesResponse>("/merchant/dues/pay", {
      method: "POST",
      body: {
        amount: input.amount,
        method: input.method,
        pin: input.pin,
        client_ref: input.clientRef,
        ...(input.locale ? { locale: input.locale } : {}),
        ...(input.storeId ? { store_id: input.storeId } : {}),
      },
    });
    // Decide from the row itself, never from "no checkout": a gateway method needs its checkout, and a manual request
    // counts only while pending (awaiting finance) or completed. Anything else (cancelled / rejected row) is a failure.
    if (isGatewayMethodId(input.method)) {
      if (res.checkout?.checkout_url && res.checkout.payment_id && res.payment.status !== "cancelled" && res.payment.status !== "reversed") {
        return { ok: true, kind: "online", paymentId: res.checkout.payment_id, checkoutUrl: res.checkout.checkout_url };
      }
      return { ok: false, reason: "gateway_error" };
    }
    if (isGatewayMethodId(res.payment.method) || (res.payment.status !== "pending" && res.payment.status !== "completed")) {
      return { ok: false, reason: "gateway_error" };
    }
    return {
      ok: true,
      kind: "manual",
      paymentId: res.payment.id,
      amount: res.payment.amount,
      storeName: res.payment.store_name,
      createdAt: res.payment.created_at,
      awaitingConfirmation: res.payment.status === "pending",
    };
  } catch (e) {
    if (isRedirectError(e)) throw e; // 401 / locked till
    // A typed reason only: the server's own text is never forwarded (the form translates the reason).
    if (!(e instanceof BlinkApiError)) console.error(e);
    return { ok: false, ...classifyPayError(e) };
  }
}

/** One online payment. The server re-checks the provider while it is pending. */
export async function getPayment(id: string): Promise<MoneyResult<ApiPayment>> {
  try {
    await requireOwner();
    const res = await blinkFetch<{ payment: ApiPayment }>(`/payments/${encodeURIComponent(id)}`);
    return { ok: true, data: res.payment };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelPayment(id: string): Promise<MoneyResult<ApiPayment>> {
  try {
    await requireOwner();
    const res = await blinkFetch<{ payment: ApiPayment }>(
      `/payments/${encodeURIComponent(id)}/cancel`,
      { method: "POST" }
    );
    return { ok: true, data: res.payment };
  } catch (e) {
    return fail(e);
  }
}
