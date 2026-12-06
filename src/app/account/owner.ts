import { codeOf } from "@/lib/blink/error-code";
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
};

/** The account-level endpoints (profile, PIN, deletion) are the signed-in owner's only. */
export async function requireOwner() {
  const session = await requireSession();
  if (session.posRole !== "owner") {
    throw new AuthError("Only the account owner can do this.", 403);
  }
  return session;
}

export function failure(e: unknown): Failure {
  if (e instanceof BlinkApiError) {
    const b = e.body ?? {};
    return {
      error: e.message,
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
