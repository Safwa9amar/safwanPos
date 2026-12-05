"use server";

import { revalidatePath } from "next/cache";

import { blinkFetch } from "@/lib/blink/client";
import { scanActionError } from "@/lib/blink/invoice-scan-api";
import { getSession } from "@/lib/blink/session";
import type {
  InvoiceScan,
  LinkStatus,
  SaveBody,
  SaveResult,
  ScanActionError,
  ScanLink,
  ScanSource,
} from "@/lib/blink/types/invoice-scan";
import { parseImageDataUrl } from "@/lib/receipt-image";

/**
 * Supplier-invoice scans through blink-server `/pos/invoice-scans/*`.
 * Nothing is saved to stock until `saveInvoiceScan`. Create and save run the
 * AI pipeline / a SQL transaction (~5-15 s): the pages that call them export
 * `maxDuration = 60`.
 */

const SIGNED_OUT: ScanActionError = { error: "You are not signed in.", code: "unknown" };
const BASE = "/pos/invoice-scans";
const id = encodeURIComponent;

export async function createInvoiceScan(
  pages: string[],
  source: Exclude<ScanSource, "phone">
): Promise<{ scan: InvoiceScan } | ScanActionError> {
  if (!(await getSession())) return SIGNED_OUT;
  if (pages.length < 1 || pages.length > 5 || !pages.every((p) => parseImageDataUrl(p))) {
    return { error: "One to five supported images are required.", code: "invalid" };
  }
  try {
    const { scan } = await blinkFetch<{ scan: InvoiceScan }>(BASE, { method: "POST", body: { pages, source } });
    return { scan };
  } catch (error) {
    return scanActionError(error, "The invoice could not be read.");
  }
}

export async function getInvoiceScan(scanId: string): Promise<{ scan: InvoiceScan } | ScanActionError> {
  if (!(await getSession())) return SIGNED_OUT;
  try {
    const { scan } = await blinkFetch<{ scan: InvoiceScan }>(`${BASE}/${id(scanId)}`);
    return { scan };
  } catch (error) {
    return scanActionError(error, "The scan could not be loaded.");
  }
}

export async function discardInvoiceScan(scanId: string): Promise<{ success: true } | ScanActionError> {
  if (!(await getSession())) return SIGNED_OUT;
  try {
    await blinkFetch(`${BASE}/${id(scanId)}/discard`, { method: "POST" });
    return { success: true };
  } catch (error) {
    return scanActionError(error, "The scan could not be discarded.");
  }
}

export async function saveInvoiceScan(
  scanId: string,
  body: SaveBody
): Promise<{ result: SaveResult } | ScanActionError> {
  if (!(await getSession())) return SIGNED_OUT;
  try {
    const { result } = await blinkFetch<{ result: SaveResult }>(`${BASE}/${id(scanId)}/save`, {
      method: "POST",
      body,
    });
    revalidatePath("/purchases");
    revalidatePath("/suppliers");
    revalidatePath("/inventory");
    return { result };
  } catch (error) {
    return scanActionError(error, "The purchase could not be saved.");
  }
}

/** "Send from phone": a 10-minute link the phone opens to upload the photos. */
export async function createScanLink(): Promise<{ link: ScanLink } | ScanActionError> {
  if (!(await getSession())) return SIGNED_OUT;
  try {
    return { link: await blinkFetch<ScanLink>(`${BASE}/links`, { method: "POST" }) };
  } catch (error) {
    return scanActionError(error, "The phone link could not be created.");
  }
}

export async function pollScanLink(token: string): Promise<{ status: LinkStatus } | ScanActionError> {
  if (!(await getSession())) return SIGNED_OUT;
  try {
    return { status: await blinkFetch<LinkStatus>(`${BASE}/links/${id(token)}`) };
  } catch (error) {
    return scanActionError(error, "The link could not be checked.");
  }
}
