"use server";

import { codeOf } from "@/lib/blink/error-code";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { AuthError, requirePermission, requireTenantId } from "@/lib/blink/session";
import type {
  ApiInviteLink,
  ApiStoreCustomer,
  ApiStoreCustomerList,
  StoreCustomerAction,
  StoreVisibility,
} from "@/lib/blink/types/private-customers";

// A private store's customers (the app's Store Settings > My Customers), for the till's store.
// Owner / manager only; the store id always comes from the session.

type Failure = { error: string; code?: string; status?: number };

function fail(e: unknown): Failure {
  if (e instanceof BlinkApiError) return { error: e.message, code: codeOf(e), status: e.status };
  if (e instanceof AuthError) return { error: e.message, code: "forbidden", status: e.status };
  return { error: e instanceof Error ? e.message : "Unexpected error" };
}

const storePath = async () => `/merchant/stores/${encodeURIComponent(await requireTenantId())}`;
const PAGE_SIZE = 20;

export async function getVisibility(): Promise<{ visibility: StoreVisibility; name: string } | Failure> {
  try {
    await requirePermission("online_manage");
    const res = await blinkFetch<{ store: { name: string; visibility?: StoreVisibility | null } }>(await storePath());
    return { visibility: res.store.visibility === "private" ? "private" : "public", name: res.store.name };
  } catch (e) {
    return fail(e);
  }
}

/** The Private switch: PATCH the store's `visibility`. Customers are kept when going public. */
export async function setVisibility(visibility: StoreVisibility): Promise<{ visibility: StoreVisibility } | Failure> {
  try {
    await requirePermission("online_manage");
    await blinkFetch(await storePath(), { method: "PATCH", body: { visibility } });
    return { visibility };
  } catch (e) {
    return fail(e);
  }
}

/** Requests (all pending) + customers (members and blocked, paged), optionally searched by name / phone. */
export async function getCustomers(q: string, page = 1): Promise<{ list: ApiStoreCustomerList } | Failure> {
  try {
    await requirePermission("online_manage");
    const list = await blinkFetch<ApiStoreCustomerList>(`${await storePath()}/customers`, {
      query: { q: q.trim() || undefined, page, limit: PAGE_SIZE },
    });
    return { list };
  } catch (e) {
    return fail(e);
  }
}

/** Add by phone (international "+213…"). Codes: own_phone, already_member. */
export async function addCustomer(phone: string): Promise<{ customer: ApiStoreCustomer } | Failure> {
  try {
    await requirePermission("online_manage");
    return await blinkFetch<{ customer: ApiStoreCustomer }>(`${await storePath()}/customers`, {
      method: "POST",
      body: { phone },
    });
  } catch (e) {
    return fail(e);
  }
}

/** Approve / decline / block / unblock. `expectedUpdatedAt` makes a stale tap a 409 (code stale). */
export async function actOnCustomer(
  id: string,
  action: StoreCustomerAction,
  expectedUpdatedAt?: string
): Promise<{ customer?: ApiStoreCustomer; deleted?: boolean } | Failure> {
  try {
    await requirePermission("online_manage");
    return await blinkFetch<{ customer?: ApiStoreCustomer; deleted?: boolean }>(
      `/merchant/store-customers/${encodeURIComponent(id)}`,
      { method: "PATCH", body: { action, ...(expectedUpdatedAt ? { expected_updated_at: expectedUpdatedAt } : {}) } }
    );
  } catch (e) {
    return fail(e);
  }
}

export async function removeCustomer(id: string): Promise<{ deleted: true } | Failure> {
  try {
    await requirePermission("online_manage");
    await blinkFetch(`/merchant/store-customers/${encodeURIComponent(id)}`, { method: "DELETE" });
    return { deleted: true };
  } catch (e) {
    return fail(e);
  }
}

export async function getInviteLink(): Promise<{ link: ApiInviteLink } | Failure> {
  try {
    await requirePermission("online_manage");
    return { link: await blinkFetch<ApiInviteLink>(`${await storePath()}/invite-link`) };
  } catch (e) {
    return fail(e);
  }
}

/** Rotates the code: the old link and QR stop working. */
export async function resetInviteLink(): Promise<{ link: ApiInviteLink } | Failure> {
  try {
    await requirePermission("online_manage");
    return { link: await blinkFetch<ApiInviteLink>(`${await storePath()}/invite-link/reset`, { method: "POST" }) };
  } catch (e) {
    return fail(e);
  }
}
