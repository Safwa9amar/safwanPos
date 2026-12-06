"use server";

import { codeOf } from "@/lib/blink/error-code";
import { isRedirectError } from "next/dist/client/components/redirect-error";

import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { AuthError, getPosSession, requireSession } from "@/lib/blink/session";
import { actionError } from "@/lib/blink/suppliers-api";
import {
  classifyPayError,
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
  return { ok: false, error: actionError(e, FALLBACK), code: codeOf(e) };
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

/** Enabled online gateways. An empty list (or a failure) hides the online choices. */
export async function getOnlineMethods(): Promise<ApiPaymentMethod[]> {
  try {
    await requireOwner();
    const res = await blinkFetch<{ methods: ApiPaymentMethod[] }>("/payments/methods");
    return res.methods ?? [];
  } catch (e) {
    actionError(e, FALLBACK); // rethrows redirects
    return [];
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
  locale?: "ar" | "fr" | "en";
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
  try {
    await requireOwner();
    const res = await blinkFetch<ApiPayDuesResponse>("/merchant/dues/pay", {
      method: "POST",
      body: {
        amount: input.amount,
        method: input.method,
        pin: input.pin,
        ...(input.locale ? { locale: input.locale } : {}),
        ...(input.storeId ? { store_id: input.storeId } : {}),
      },
    });
    if (res.checkout) {
      return {
        ok: true,
        kind: "online",
        paymentId: res.checkout.payment_id,
        checkoutUrl: res.checkout.checkout_url,
      };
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
    const failure = classifyPayError(e);
    if (failure.reason === "error" && !failure.message && e instanceof BlinkApiError) {
      failure.message = e.message;
    }
    return { ok: false, ...failure };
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
