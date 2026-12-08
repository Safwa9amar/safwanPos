"use server";

import { codeOf } from "@/lib/blink/error-code";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { AuthError, requirePermission, requireTenantId } from "@/lib/blink/session";
import type { ApiRiderLookup, ApiStoreDriver, CreateDriverBody, UpdateDriverBody } from "@/lib/blink/types/riders";

// The store's own riders (the app's Store Settings > Manage Riders), for the till's store.
// Owner / manager only; the store id always comes from the session.

type Failure = { error: string; code?: string; status?: number };

function fail(e: unknown): Failure {
  if (e instanceof BlinkApiError) return { error: e.message, code: codeOf(e), status: e.status };
  if (e instanceof AuthError) return { error: e.message, code: "forbidden", status: e.status };
  return { error: e instanceof Error ? e.message : "Unexpected error" };
}

const storeDrivers = async () => `/merchant/stores/${encodeURIComponent(await requireTenantId())}/drivers`;

export async function getDrivers(): Promise<{ drivers: ApiStoreDriver[] } | Failure> {
  try {
    await requirePermission("online_manage");
    return await blinkFetch<{ drivers: ApiStoreDriver[] }>(await storeDrivers());
  } catch (e) {
    return fail(e);
  }
}

/** Finds a Blink rider by phone (any format). `status` 404 = no Blink rider with this number. */
export async function lookupRider(phone: string): Promise<{ rider: ApiRiderLookup } | Failure> {
  try {
    await requirePermission("online_manage");
    return await blinkFetch<{ rider: ApiRiderLookup }>("/merchant/riders/lookup", { query: { phone } });
  } catch (e) {
    return fail(e);
  }
}

/** Invites a Blink rider (lands `invited` until they accept). The server no longer adds external drivers. */
export async function inviteRider(riderId: string): Promise<{ driver: ApiStoreDriver } | Failure> {
  try {
    await requirePermission("online_manage");
    const body: CreateDriverBody = { kind: "blink", rider_id: riderId };
    return await blinkFetch<{ driver: ApiStoreDriver }>(await storeDrivers(), { method: "POST", body });
  } catch (e) {
    return fail(e);
  }
}

export async function updateDriver(id: string, patch: UpdateDriverBody): Promise<{ driver: ApiStoreDriver } | Failure> {
  try {
    await requirePermission("online_manage");
    return await blinkFetch<{ driver: ApiStoreDriver }>(`/merchant/drivers/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: patch,
    });
  } catch (e) {
    return fail(e);
  }
}

/** Removes a driver, or cancels a pending invitation. */
export async function removeDriver(id: string): Promise<{ ok: true } | Failure> {
  try {
    await requirePermission("online_manage");
    await blinkFetch(`/merchant/drivers/${encodeURIComponent(id)}`, { method: "DELETE" });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
