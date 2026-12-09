import { codeOf, genericErrorMessage } from "@/lib/blink/error-code";
import "server-only";

import { BlinkApiError } from "@/lib/blink/client";
import { AuthError, requireSession } from "@/lib/blink/session";

/** What an account action answers on failure (never throws to the client). */
export type Failure = {
  error: string;
  code?: string;
  status?: number;
  /** Wrong PIN: tries left before the PIN locks. */
  attemptsLeft?: number;
  /** PIN locked: seconds until it can be retried. */
  retryAfter?: number;
  /** Account deletion refused (409): `dues` | `active_jobs` | `open_orders`. */
  blocked?: string;
  /** What the server's own text meant, for the answers that carry no `code` (the text itself is never forwarded by `generic` actions). */
  reason?: "pin_not_set_up" | "no_phone" | "phone_unverified";
};

/** The codeless 400s the PIN endpoints send, recognised by their text (a wording change falls back to the generic message). */
function reasonOf(message: string): Failure["reason"] {
  if (/pin not set up/i.test(message)) return "pin_not_set_up";
  if (/no phone number/i.test(message)) return "no_phone";
  if (/not verified on your account|verify your phone number/i.test(message)) return "phone_unverified";
  return undefined;
}

/** The account-level endpoints (profile, PIN, deletion) are the signed-in owner's only. */
export async function requireOwner() {
  const session = await requireSession();
  if (session.posRole !== "owner") {
    throw new AuthError("Only the account owner can do this.", 403);
  }
  return session;
}

/**
 * `generic`: for the PIN actions, whose screens translate by `code` / `reason` / `status`: the server's text is not forwarded,
 * a neutral message keyed by code / status is returned instead.
 */
export function failure(e: unknown, generic = false): Failure {
  if (e instanceof BlinkApiError) {
    const b = e.body ?? {};
    return {
      error: generic ? genericErrorMessage(e, "Something went wrong. Please try again.") : e.message,
      reason: reasonOf(e.message),
      code: codeOf(e),
      status: e.status,
      attemptsLeft: typeof b.attempts_left === "number" ? b.attempts_left : undefined,
      retryAfter: typeof b.retry_after === "number" ? b.retry_after : undefined,
      blocked: e.status === 409 && typeof b.code === "string" ? b.code : undefined,
    };
  }
  if (e instanceof AuthError) return { error: e.message, code: "forbidden", status: e.status };
  // Next's login / lock redirect must propagate.
  throw e;
}
