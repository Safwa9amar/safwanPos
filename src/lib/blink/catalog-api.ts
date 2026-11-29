import "server-only";

import { isRedirectError } from "next/dist/client/components/redirect-error";

import { BlinkApiError } from "@/lib/blink/client";

/** Message for a failed blink-server call (re-throws Next's login redirect). */
export function catalogError(error: unknown, fallback: string): string {
  if (isRedirectError(error)) throw error;
  if (error instanceof BlinkApiError && error.message) return error.message;
  console.error(error);
  return fallback;
}

/** The API error behind a failed call (redirects re-thrown), or null for anything else. */
export function asApiError(error: unknown): BlinkApiError | null {
  if (isRedirectError(error)) throw error;
  return error instanceof BlinkApiError ? error : null;
}
