import "server-only";

import { isRedirectError } from "next/dist/client/components/redirect-error";

import { BlinkApiError } from "@/lib/blink/client";

/**
 * Message for a failed blink-server call. Re-throws Next's redirect: a 401
 * makes `blinkFetch` redirect to `/login`, and a catch-all must not swallow it.
 */
export function actionError(error: unknown, fallback: string): string {
  if (isRedirectError(error)) throw error;
  if (error instanceof BlinkApiError && error.message) return error.message;
  console.error(error);
  return fallback;
}

/** `"" | undefined | null` → null; otherwise the trimmed string. */
export const nullable = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
};
