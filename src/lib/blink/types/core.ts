/**
 * Core Blink POS types — auth/session/store shapes shared by the shell.
 * Field names mirror blink-server `/pos/*` (snake_case on the wire).
 */

/** POS roles. `owner` = the signed-in merchant (no staff claim). */
export type PosRole = "owner" | "manager" | "cashier" | "repair";
/** Roles a `pos_staff` row can hold. */
export type StaffRole = Exclude<PosRole, "owner">;
/** The unlocked staff member. `title` and `permissions` (the STORED overrides) are missing on an older server. */
export interface StaffInfo {
  id: string;
  name: string;
  role: StaffRole;
  title?: string | null;
  permissions?: Record<string, boolean> | null;
}

/** The roles safwanPos used. Kept so un-ported domain code keeps compiling. */
export type LegacyRole = "ADMIN" | "CASHIER" | "PHONE_REPAIR";

export interface PosUserDto {
  id: string;
  full_name: string | null;
  phone: string | null;
  avatar: string | null;
}

export interface PosStoreDto {
  id: string;
  name: string;
  logo: string | null;
  /** `active` stores can sign in; others are listed with their status. */
  status?: string | null;
}

export interface PosStaffDto {
  id: string;
  name: string;
  role: StaffRole;
  is_active?: boolean;
  /** Missing on a server that predates permissions. */
  title?: string | null;
  permissions?: Record<string, boolean> | null;
}

/** `{ access_token, refresh_token, expires_at, user, store }` from every token-minting endpoint. */
export interface PosTokenResponse {
  /** The unlocked staff member; null = the owner. */
  staff?: StaffInfo | null;
  access_token: string;
  refresh_token: string;
  /** ISO string or epoch seconds/ms — parse with `parseExpiry`. */
  expires_at: string | number;
  user: PosUserDto;
  store: PosStoreDto;
}

/** `verify-otp` when the merchant owns several stores. */
export interface PosPickResponse {
  needs_store: true;
  stores: PosStoreDto[];
  pick_token: string;
}

/** `verify-otp` with a single store: the session is inside `tokens`. */
export interface PosSignedInResponse {
  needs_store: false;
  tokens: PosTokenResponse;
}

/** Phone/OAuth sign-in for someone who is not a merchant (yet): finish the sign-up first. */
export interface PosOnboardingResponse {
  needs_store: false;
  needs_onboarding: true;
  /** 60-minute bearer for `/pos/auth/onboarding*`; every outcome returns a fresh one. */
  onboarding_token: string;
  onboarding: PosOnboardingState;
}

export interface PosOnboardingState {
  step: "account" | "store" | "review";
  /** A Blink account already exists for this identity (it only needs the merchant role). */
  account_exists: boolean;
  prefill: {
    first_name: string | null;
    middle_name: string | null;
    last_name: string | null;
    email: string | null;
    phone: string | null;
  };
  stores: PosStoreDto[];
}

/** Outcome of `verify-otp`, `oauth` and every `onboarding*` call. */
export type PosVerifyOtpResponse = PosSignedInResponse | PosPickResponse | PosOnboardingResponse;

export function isPickResponse(r: PosVerifyOtpResponse): r is PosPickResponse {
  return r.needs_store === true;
}

export function isOnboardingResponse(r: PosVerifyOtpResponse): r is PosOnboardingResponse {
  return r.needs_store === false && "needs_onboarding" in r && r.needs_onboarding === true;
}

/** `GET /pos/me` */
export interface PosMeResponse {
  user: PosUserDto;
  store: PosStoreDto;
  stores: PosStoreDto[];
  staff: StaffInfo | null;
}

/** Decoded (unverified) `pos_at` claims. */
export interface PosClaims {
  typ?: string;
  sub: string;
  sid?: string;
  store_id: string;
  staff_id?: string | null;
  staff_role?: StaffRole | null;
  exp: number;
}

/** What client components get from `useAuth().user`. */
export interface AuthUser {
  id: string;
  /** Display name: the staff member when one is unlocked, else the merchant. */
  name: string | null;
  phone: string | null;
  /** Legacy field (no email auth any more). Always "". */
  email: string;
  avatar: string | null;
  /** New role model. */
  posRole: PosRole;
  /** Legacy role: owner|manager → ADMIN, cashier → CASHIER, repair → PHONE_REPAIR. */
  role: LegacyRole;
  storeId: string;
  /** Alias of storeId (the tenant is the Blink store). */
  tenantId: string;
  store: PosStoreDto;
  stores: PosStoreDto[];
  staff: StaffInfo | null;
  /** The merchant's own name (even while a staff member is unlocked). */
  ownerName: string | null;
}
