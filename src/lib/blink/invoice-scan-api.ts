import "server-only";

import { isRedirectError } from "next/dist/client/components/redirect-error";

import { BlinkApiError } from "@/lib/blink/client";
import type { DuplicateRef, ScanActionError, ScanErrorCode } from "@/lib/blink/types/invoice-scan";

function codeFor(e: BlinkApiError): ScanErrorCode {
  // Blink unreachable: the fetch failed, or the gateway in front of it timed out / is down. (A bare 502 stays an AI failure: the server uses it for ocr_failed / ai_failed.)
  if (e.status === 0 || e.status === 503 || e.status === 504) return "network";
  if (e.code === "duplicate_invoice") return "duplicate_invoice";
  if (e.code === "scan_not_ready") return "scan_not_ready";
  if (e.status === 410 || e.code === "link_expired") return "link_expired";
  if (e.status === 429) return "throttled";
  if (e.status === 501) return "ai_unavailable";
  if (e.status === 502) return e.code === "ocr_failed" ? "ocr_failed" : "ai_failed";
  if (e.status === 404) return "not_found";
  if (e.status === 400) return "invalid";
  return "unknown";
}

/**
 * Maps a failed blink-server call to the typed error the scan screens branch on.
 * Re-throws Next's redirect (a 401 redirects to /login and must not be swallowed).
 */
export function scanActionError(error: unknown, fallback: string): ScanActionError {
  if (isRedirectError(error)) throw error;
  if (error instanceof BlinkApiError) {
    const code = codeFor(error);
    const duplicate = (error.body as { duplicate?: DuplicateRef } | undefined)?.duplicate;
    return { error: error.message || fallback, code, ...(duplicate ? { duplicate } : {}) };
  }
  console.error(error);
  return { error: fallback, code: "unknown" };
}
