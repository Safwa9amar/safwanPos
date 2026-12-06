import "server-only";

import { isRedirectError } from "next/dist/client/components/redirect-error";

import { codeOf } from "@/lib/blink/error-code";
import { BlinkApiError } from "@/lib/blink/client";
import { getSession, type SessionUser } from "@/lib/blink/session";

/**
 * Shared plumbing of the repairs server actions: the role check (repairs are the shop owner's /
 * manager's / repair technician's side — a Server Action never passes through middleware, so every
 * action checks again, and blink-server enforces the same gate) and error mapping.
 */
const REPAIR_ROLES = ["ADMIN", "PHONE_REPAIR"];

export type Result<T = object> = ({ success: true } & T) | { success?: false; error: string; code?: string };

export async function repairSession(): Promise<SessionUser | { error: string }> {
  const session = await getSession();
  if (!session) return { error: "You are not signed in." };
  if (!REPAIR_ROLES.includes(session.role)) return { error: "You do not have access to repairs." };
  return session;
}

/**
 * Message for a failed blink-server call. Re-throws Next's redirect: a 401 makes `blinkFetch`
 * redirect to `/login`, and a catch-all must not swallow it.
 */
export function actionError(error: unknown, fallback: string): { error: string; code?: string } {
  if (isRedirectError(error)) throw error;
  // The server's own `code` rides along (e.g. `repair_credit_exceeded`) so the page can show a plain sentence in the shop's language.
  // `code` is the API's own, or `"network"` when Blink itself could not be reached (so a read falls back to the saved copy and a write is queued).
  const code = codeOf(error);
  if (error instanceof BlinkApiError && error.message) return { error: error.message, ...(code ? { code } : {}) };
  console.error(fallback, error);
  return { error: fallback, ...(code ? { code } : {}) };
}
