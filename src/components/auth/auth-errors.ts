import type { ActionError } from "@/lib/blink/auth-actions";

const KNOWN_ERRORS = [
  "invalid_phone",
  "invalid_otp",
  "not_merchant",
  "no_store",
  "rate_limited",
  "network",
  "store_not_active",
  "pick_expired",
  "session_ended",
  "handoff_invalid",
  "pos_not_configured",
  "email_in_use",
  "phone_in_use",
  "onboarding_expired",
  "oauth_failed",
];

export type AuthStep = "phone" | "otp" | "store" | "signup";

/** Server/HTTP failure → one of the `login.errors.*` keys. */
export function authErrorKey(err: Pick<ActionError, "code" | "status">, step: AuthStep): string {
  if (err.code && KNOWN_ERRORS.includes(err.code)) return err.code;
  if (err.status === 429) return "rate_limited";
  if (err.status === 0) return "network";
  if (step === "signup") return "generic";
  if (err.status === 403) return "not_merchant";
  if (step === "otp" && (err.status === 400 || err.status === 401)) return "invalid_otp";
  return "generic";
}
