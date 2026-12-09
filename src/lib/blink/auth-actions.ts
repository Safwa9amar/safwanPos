"use server";

import { redirect } from "next/navigation";

import {
  clearOnboardingToken,
  clearSessionCookies,
  getOnboardingToken,
  setLocked,
  setOnboardingToken,
  setSessionCookies,
} from "@/lib/blink/auth-cookies";
import { BlinkApiError, blinkFetch } from "@/lib/blink/client";
import { dzPhoneToE164, isAlgerianMobile } from "@/lib/blink/phone";
import { getPosProfile, getPosSession } from "@/lib/blink/session";
import { CreateStoreSchema, type ApiOwnedStore } from "@/lib/blink/types/stores";
import {
  isOnboardingResponse,
  isPickResponse,
  type PosOnboardingState,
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
  | { ok: true; status: "onboarding" }
  | ActionError;

/**
 * Turns a sign-in outcome (verify-otp / oauth / onboarding*) into cookies + a
 * result: tokens → session cookies (and the onboarding cookie goes away),
 * onboarding → the fresh onboarding token is stored.
 */
async function applyOutcome(
  res: PosVerifyOtpResponse
): Promise<
  | { ok: true; status: "signed_in" }
  | { ok: true; status: "pick_store"; stores: PosStoreDto[]; pickToken: string }
  | { ok: true; status: "onboarding"; state: PosOnboardingState }
> {
  if (isPickResponse(res)) {
    await clearOnboardingToken();
    return { ok: true, status: "pick_store", stores: res.stores, pickToken: res.pick_token };
  }
  if (isOnboardingResponse(res)) {
    await setOnboardingToken(res.onboarding_token);
    return { ok: true, status: "onboarding", state: res.onboarding };
  }
  await setSessionCookies(res.tokens);
  await setLocked(false);
  await clearOnboardingToken();
  return { ok: true, status: "signed_in" };
}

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
    const out = await applyOutcome(res);
    return out.status === "onboarding" ? { ok: true, status: "onboarding" } : out;
  } catch (e) {
    return fail(e);
  }
}

/** "Continue with Google / Apple": exchanges the Supabase access token for a POS outcome. */
export async function oauthSignIn(accessToken: string): Promise<VerifyOtpResult> {
  try {
    const res = await blinkFetch<PosVerifyOtpResponse>("/pos/auth/oauth", {
      method: "POST",
      bearer: accessToken,
    });
    const out = await applyOutcome(res);
    return out.status === "onboarding" ? { ok: true, status: "onboarding" } : out;
  } catch (e) {
    return fail(e);
  }
}

// --- Merchant sign-up (onboarding) ------------------------------------------

export type OnboardingResult =
  | { ok: true; status: "signed_in" }
  | { ok: true; status: "pick_store"; stores: PosStoreDto[]; pickToken: string }
  | { ok: true; status: "onboarding"; state: PosOnboardingState }
  | ActionError;

const EXPIRED: ActionError = { ok: false, error: "onboarding_expired", code: "onboarding_expired", status: 401 };

/** Runs an onboarding call with the cookie's bearer and re-stores the refreshed token. */
async function onboardingCall<T>(
  run: (bearer: string) => Promise<T>,
  apply: (res: T) => Promise<OnboardingResult>
): Promise<OnboardingResult> {
  const bearer = await getOnboardingToken();
  if (!bearer) return EXPIRED;
  try {
    return await apply(await run(bearer));
  } catch (e) {
    if (e instanceof BlinkApiError && e.code === "onboarding_expired") {
      await clearOnboardingToken();
    }
    return fail(e);
  }
}

const outcome = (bearer: string, path: string, body?: unknown, method: "GET" | "POST" = "POST") =>
  blinkFetch<PosVerifyOtpResponse>(path, { method, body, bearer });

export async function getOnboarding(): Promise<OnboardingResult> {
  return onboardingCall((b) => outcome(b, "/pos/auth/onboarding", undefined, "GET"), applyOutcome);
}

export interface OnboardingAccountValues {
  firstName: string;
  middleName?: string;
  lastName: string;
  email?: string;
}

/** Account step. For an existing Blink account pass nothing: it only gains the merchant role. */
export async function submitOnboardingAccount(
  values?: OnboardingAccountValues
): Promise<OnboardingResult> {
  const body = values
    ? {
        first_name: values.firstName.trim(),
        ...(values.middleName?.trim() ? { middle_name: values.middleName.trim() } : {}),
        last_name: values.lastName.trim(),
        ...(values.email?.trim() ? { email: values.email.trim() } : {}),
      }
    : {};
  return onboardingCall((b) => outcome(b, "/pos/auth/onboarding/account", body), applyOutcome);
}

const UPLOAD_TYPES: Record<"image" | "document", Set<string>> = {
  image: new Set(["image/jpeg", "image/png", "image/webp"]),
  document: new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]),
};
const MAX_DATA_URL = 11_500_000;

type OnboardingFailure = { error: string; code?: string };

async function onboardingBearer(): Promise<string | OnboardingFailure> {
  const b = await getOnboardingToken();
  return b ?? { error: "onboarding_expired", code: "onboarding_expired" };
}

async function failureOf(e: unknown): Promise<OnboardingFailure> {
  if (e instanceof BlinkApiError) {
    if (e.code === "onboarding_expired") await clearOnboardingToken();
    return { error: e.message, code: e.code };
  }
  throw e;
}

/** Same contract as `uploadMerchantFile`, authenticated with the onboarding bearer. */
export async function onboardingUpload(
  dataUrl: string,
  kind: "image" | "document"
): Promise<{ url: string } | OnboardingFailure> {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m || !UPLOAD_TYPES[kind]?.has(m[1])) return { error: "Unsupported file.", code: "invalid" };
  if (dataUrl.length > MAX_DATA_URL) return { error: "File too large (max 8MB).", code: "too_large" };
  const bearer = await onboardingBearer();
  if (typeof bearer !== "string") return bearer;
  try {
    const res = await blinkFetch<{ url: string }>("/pos/auth/onboarding/uploads", {
      method: "POST",
      body: { base64: m[2], content_type: m[1], kind },
      bearer,
    });
    return { url: res.url };
  } catch (e) {
    return await failureOf(e);
  }
}

/** Same contract as `createStore`, authenticated with the onboarding bearer. */
export async function onboardingCreateStore(
  input: unknown
): Promise<{ store: ApiOwnedStore } | OnboardingFailure> {
  const parsed = CreateStoreSchema.safeParse(input);
  if (!parsed.success) return { error: "Invalid store details.", code: "invalid" };
  const bearer = await onboardingBearer();
  if (typeof bearer !== "string") return bearer;
  try {
    const res = await blinkFetch<{ store: ApiOwnedStore }>("/pos/auth/onboarding/stores", {
      method: "POST",
      body: parsed.data,
      bearer,
    });
    return { store: res.store };
  } catch (e) {
    return await failureOf(e);
  }
}

/** Abandon the sign-up ("use another number"). */
export async function cancelOnboarding(): Promise<void> {
  await clearOnboardingToken();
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
  current: { id: string; name: string; role: StaffRole; title?: string | null } | null;
  /** Active staff the caller may switch to. May be only `current` for staff tokens. */
  staff: { id: string; name: string; role: StaffRole; title?: string | null }[];
}

/**
 * Active staff of this store from the server (`/pos/staff/pick`, open to any POS token). The lock screen
 * prefers it when online; null = could not be fetched (offline or session ended): use the copy on this PC.
 */
export async function getStaffPick(): Promise<LockOptions["staff"] | null> {
  try {
    if (!(await getPosSession())) return null;
    const res = await blinkFetch<{ staff: PosStaffDto[] }>("/pos/staff/pick");
    return res.staff.map((s) => ({ id: s.id, name: s.name, role: s.role, title: s.title ?? null }));
  } catch (e) {
    if (!(e instanceof BlinkApiError)) throw e;
    return null;
  }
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
 * Sets (or, with `pin: null`, removes) the owner till PIN: the PIN that opens the till for the owner with no internet.
 * Owner only; the Blink account PIN confirms it. The verifier reaches the till through the next sync, never from here.
 */
export async function setOwnerTillPin(
  pin: string | null,
  accountPin: string
): Promise<{ ok: true; hasOwnerPin: boolean } | ActionError> {
  try {
    const res = await blinkFetch<{ has_owner_pin: boolean }>("/pos/staff/owner-pin", {
      method: "PUT",
      body: { pin, account_pin: accountPin },
    });
    return { ok: true, hasOwnerPin: res.has_owner_pin };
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
