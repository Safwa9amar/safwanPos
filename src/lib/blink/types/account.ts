/**
 * Wire shapes + pure helpers for the merchant's own account: profile, PIN and
 * account deletion (`/auth/*`). Mirrors the Blink app's merchant profile store
 * (`store/merchant/profile-store.ts`) so both apps read and write the same way.
 */

export type ServerGender = "male" | "female";

/** `GET /auth/profile` → `user` (only what the POS reads). */
export interface ApiAuthUser {
  id: string;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  email: string | null;
  phone_number: string | null;
  gender: string | null;
  birthday: string | null;
  address: string | null;
  wilaya: string | null;
  wilaya_code: string | null;
  bank_rib: string | null;
  profile_picture: string | null;
}

/** Body of `PATCH /auth/profile` (every field optional; the server never clears one). */
export interface UpdateProfileBody {
  first_name?: string;
  last_name?: string;
  email?: string;
  gender?: ServerGender;
  birthday?: string;
  wilaya?: string;
  wilaya_code?: string;
  bank_rib?: string;
  profile_picture?: string;
}

/** The profile form (strings only, so inputs stay controlled). */
export interface ProfileValues {
  fullName: string;
  gender: "" | ServerGender;
  /** ISO `yyyy-mm-dd` (what `<input type="date">` holds). */
  birthday: string;
  email: string;
  wilayaCode: string;
  bankRib: string;
}

export const EMPTY_PROFILE: ProfileValues = {
  fullName: "",
  gender: "",
  birthday: "",
  email: "",
  wilayaCode: "",
  bankRib: "",
};

/** First name + the rest as last name — the app's own split of its single "Full name" field. */
export function splitFullName(fullName: string): { first_name?: string; last_name?: string } {
  const [first, ...rest] = fullName.trim().split(/\s+/).filter(Boolean);
  if (!first) return {};
  return rest.length ? { first_name: first, last_name: rest.join(" ") } : { first_name: first };
}

export function joinFullName(user: Pick<ApiAuthUser, "first_name" | "last_name">): string {
  return [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
}

export const serverGenderToForm = (g: string | null | undefined): ProfileValues["gender"] => {
  const v = (g ?? "").toLowerCase();
  return v === "male" || v === "female" ? v : "";
};

/** The server may hold a full timestamp; the date input needs `yyyy-mm-dd`. */
export const isoDay = (d: string | null | undefined): string => {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(d ?? "");
  return m ? m[1] : "";
};

export function toProfileValues(user: ApiAuthUser): ProfileValues {
  return {
    fullName: joinFullName(user),
    gender: serverGenderToForm(user.gender),
    birthday: isoDay(user.birthday),
    email: user.email ?? "",
    wilayaCode: user.wilaya_code ?? "",
    bankRib: user.bank_rib ?? "",
  };
}

/**
 * The PATCH body for the fields that changed. Like the app, an emptied field is
 * not sent (the server has no way to clear one); `wilaya` always travels with
 * its code.
 */
export function toProfilePatch(
  values: ProfileValues,
  initial: ProfileValues,
  wilayaName: (code: string) => string | null
): UpdateProfileBody {
  const body: UpdateProfileBody = {};
  const changed = <K extends keyof ProfileValues>(k: K) => values[k] !== initial[k];

  if (changed("fullName")) Object.assign(body, splitFullName(values.fullName));
  if (changed("email") && values.email.trim()) body.email = values.email.trim();
  if (changed("gender") && values.gender) body.gender = values.gender;
  if (changed("birthday") && values.birthday) body.birthday = values.birthday;
  if (changed("wilayaCode") && values.wilayaCode) {
    const name = wilayaName(values.wilayaCode);
    if (name) {
      body.wilaya = name;
      body.wilaya_code = values.wilayaCode;
    }
  }
  if (changed("bankRib") && values.bankRib.trim()) body.bank_rib = values.bankRib.trim();
  return body;
}

// ─── PIN ──────────────────────────────────────────────────────────────

/** The server accepts exactly 4 digits (`setupPinSchema` / `changePinSchema`). */
export const PIN_LENGTH = 4;

export type PinIssue = "length" | "mismatch" | "same_as_current";

export const isValidPin = (pin: string): boolean => new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);

/** Keeps digits only, capped to the PIN length (what a PIN input shows while typing). */
export const sanitizePin = (raw: string): string => raw.replace(/\D/g, "").slice(0, PIN_LENGTH);

/** Setup: a valid PIN typed twice. */
export function checkNewPin(pin: string, confirm: string): PinIssue | null {
  if (!isValidPin(pin)) return "length";
  if (pin !== confirm) return "mismatch";
  return null;
}

/** Change: the current PIN, a different valid new one, typed twice. */
export function checkPinChange(current: string, next: string, confirm: string): PinIssue | null {
  if (!isValidPin(current) || !isValidPin(next)) return "length";
  if (next !== confirm) return "mismatch";
  if (next === current) return "same_as_current";
  return null;
}

// ─── Account deletion ─────────────────────────────────────────────────

export const DELETION_REASONS = [
  "no_longer_use",
  "privacy_concerns",
  "technical_issues",
  "too_many_notifications",
  "other",
] as const;
export type DeletionReason = (typeof DELETION_REASONS)[number];

/** Server caps (`deletionRequestSchema`). */
export const FEEDBACK_MAX_LENGTH = 1000;

/** Why the server refuses a deletion (409 `code`). */
export type DeletionBlockCode = "dues" | "active_jobs" | "open_orders";

export const isDeletionBlockCode = (v: unknown): v is DeletionBlockCode =>
  v === "dues" || v === "active_jobs" || v === "open_orders";

export interface DeletionRequestBody {
  reason?: string;
  feedback?: string;
}

/** What to send: empty fields are left out. */
export function toDeletionBody(reason: DeletionReason | null, feedback: string): DeletionRequestBody {
  const body: DeletionRequestBody = {};
  if (reason) body.reason = reason;
  const f = feedback.trim().slice(0, FEEDBACK_MAX_LENGTH);
  if (f) body.feedback = f;
  return body;
}
