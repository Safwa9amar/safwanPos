"use server";

import { redirect } from "next/navigation";

import {
  clearSessionCookies,
  setLocked,
  setSessionCookies,
} from "@/lib/blink/auth-cookies";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { dzPhoneToE164, isAlgerianMobile } from "@/lib/blink/phone";
import { getPosProfile, getPosSession } from "@/lib/blink/session";
import {
  isPickResponse,
  type PosStaffDto,
  type PosStoreDto,
  type PosTokenResponse,
  type PosVerifyOtpResponse,
  type StaffRole,
} from "@/lib/blink/types/core";

/**
 * Server actions for the POS auth UI. Every one sets/clears the `pos_*`
 * cookies itself; the UI only needs to navigate on `ok`.
 */

export type ActionError = {
  ok: false;
  error: string;
  code?: string;
  status?: number;
  /** Wrong PIN: tries left before the PIN locks. */
  attemptsLeft?: number;
  /** PIN locked: seconds until it can be retried. */
  retryAfter?: number;
};

function fail(e: unknown): ActionError {
  if (e instanceof BlinkApiError) {
    const attempts = e.body?.attempts_left;
    const retry = e.body?.retry_after;
    return {
      ok: false,
      error: e.message,
      code: e.code,
      status: e.status,
      attemptsLeft: typeof attempts === "number" ? attempts : undefined,
      retryAfter: typeof retry === "number" ? retry : undefined,
    };
  }
  // `redirect()` throws a control-flow error that must propagate.
  throw e;
}

// --- Login: phone → OTP → (store) -------------------------------------------

export async function sendOtp(
  phone: string
): Promise<{ ok: true } | ActionError> {
  if (!isAlgerianMobile(phone)) {
    return { ok: false, error: "invalid_phone", code: "invalid_phone" };
  }
  try {
    await blinkFetch("/pos/auth/send-otp", {
      method: "POST",
      body: { phone: dzPhoneToE164(phone) },
      anonymous: true,
    });
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export type VerifyOtpResult =
  | { ok: true; status: "signed_in" }
  | { ok: true; status: "pick_store"; stores: PosStoreDto[]; pickToken: string }
  | ActionError;

export async function verifyOtp(
  phone: string,
  code: string
): Promise<VerifyOtpResult> {
  try {
    const res = await blinkFetch<PosVerifyOtpResponse>("/pos/auth/verify-otp", {
      method: "POST",
      body: { phone: dzPhoneToE164(phone), token: code.trim() },
      anonymous: true,
    });
    if (isPickResponse(res)) {
      return {
        ok: true,
        status: "pick_store",
        stores: res.stores,
        pickToken: res.pick_token,
      };
    }
    await setSessionCookies(res.tokens);
    await setLocked(false);
    return { ok: true, status: "signed_in" };
  } catch (e) {
    return fail(e);
  }
}

export async function selectStore(
  pickToken: string,
  storeId: string
): Promise<{ ok: true } | ActionError> {
  try {
    const res = await blinkFetch<PosTokenResponse>("/pos/auth/select-store", {
      method: "POST",
      body: { pick_token: pickToken, store_id: storeId },
      anonymous: true,
    });
    await setSessionCookies(res);
    await setLocked(false);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// --- Store switcher ----------------------------------------------------------

export async function switchStore(
  storeId: string
): Promise<{ ok: true } | ActionError> {
  try {
    const res = await blinkFetch<PosTokenResponse>("/pos/auth/switch-store", {
      method: "POST",
      body: { store_id: storeId },
    });
    await setSessionCookies(res);
    await setLocked(false);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// --- PIN lock / staff switcher ----------------------------------------------

export interface LockOptions {
  ownerName: string | null;
  storeName: string;
  storeLogo: string | null;
  /** The staff member currently unlocked (null = owner). */
  current: { id: string; name: string; role: StaffRole } | null;
  /** Active staff the caller may switch to. May be only `current` for staff tokens. */
  staff: { id: string; name: string; role: StaffRole }[];
}

export async function getLockOptions(): Promise<LockOptions | null> {
  if (!(await getPosSession())) return null;
  const me = await getPosProfile();
  if (!me) return null;

  // `/pos/staff/pick`: active staff of this store, open to any POS token
  // (so a cashier's lock screen can list colleagues too).
  let staff: LockOptions["staff"] = [];
  try {
    const res = await blinkFetch<{ staff: PosStaffDto[] }>("/pos/staff/pick");
    staff = res.staff.map((s) => ({ id: s.id, name: s.name, role: s.role }));
  } catch (e) {
    if (!(e instanceof BlinkApiError)) throw e;
    if (me.staff) staff = [me.staff];
  }

  return {
    ownerName: me.user.full_name,
    storeName: me.store.name,
    storeLogo: me.store.logo,
    current: me.staff,
    staff,
  };
}

export async function unlockStaff(
  staffId: string,
  pin: string
): Promise<{ ok: true } | ActionError> {
  try {
    const res = await blinkFetch<PosTokenResponse>("/pos/staff/unlock", {
      method: "POST",
      body: { staff_id: staffId, pin },
    });
    await setSessionCookies(res);
    await setLocked(false);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** "Back to owner": needs the OWNER's PIN, so a cashier can't elevate. */
export async function lockToOwner(
  pin: string
): Promise<{ ok: true } | ActionError> {
  try {
    const res = await blinkFetch<PosTokenResponse>("/pos/staff/lock", {
      method: "POST",
      body: { pin },
    });
    await setSessionCookies(res);
    await setLocked(false);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Put the till on the PIN screen without signing out. The lock is enforced by
 * blink-server (`/pos/staff/lock-screen` locks the session and drops any
 * unlocked staff member); the `pos_lock` cookie only routes the browser.
 */
export async function lockTill(): Promise<void> {
  try {
    const res = await blinkFetch<PosTokenResponse>("/pos/staff/lock-screen", { method: "POST" });
    await setSessionCookies(res);
  } catch (e) {
    // Already locked (423 redirects inside blinkFetch) or the API is down: still
    // show the lock screen; it can only unlock through the server.
    if (!(e instanceof BlinkApiError)) throw e;
  }
  await setLocked(true);
  redirect("/lock");
}

// --- Logout -----------------------------------------------------------------

export async function logout(): Promise<void> {
  try {
    await blinkFetch("/pos/auth/logout", { method: "POST" });
  } catch {
    // Best effort: still clear the local cookies.
  }
  await clearSessionCookies();
  redirect("/login");
}
