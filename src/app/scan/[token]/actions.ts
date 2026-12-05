"use server";

import { blinkFetch } from "@/lib/blink/client";
import { scanActionError } from "@/lib/blink/invoice-scan-api";
import type { PhoneLinkInfo, ScanActionError } from "@/lib/blink/types/invoice-scan";
import { parseImageDataUrl } from "@/lib/receipt-image";

/**
 * Public phone-upload actions: no POS session (the phone has none). The link
 * token is the only credential; blink-server answers 410 once it has expired or
 * been used.
 */

export async function getPhoneLink(token: string): Promise<{ info: PhoneLinkInfo } | ScanActionError> {
  try {
    const info = await blinkFetch<PhoneLinkInfo>(`/pos/invoice-scans/phone/${encodeURIComponent(token)}`, {
      anonymous: true,
    });
    return { info };
  } catch (error) {
    return scanActionError(error, "This link could not be checked.");
  }
}

export async function uploadPhonePages(token: string, pages: string[]): Promise<{ success: true } | ScanActionError> {
  if (pages.length < 1 || pages.length > 5 || !pages.every((p) => parseImageDataUrl(p))) {
    return { error: "One to five supported images are required.", code: "invalid" };
  }
  try {
    await blinkFetch(`/pos/invoice-scans/phone/${encodeURIComponent(token)}`, {
      method: "POST",
      anonymous: true,
      body: { pages },
    });
    return { success: true };
  } catch (error) {
    return scanActionError(error, "The photos could not be sent.");
  }
}
