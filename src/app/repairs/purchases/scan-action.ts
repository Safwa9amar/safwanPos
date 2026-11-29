"use server";

import { blinkFetch } from "@/lib/blink/client";
import { actionError, repairSession } from "@/lib/blink/repairs-api";
import { camelize, type ReceiptScan } from "@/lib/blink/types/repairs";
import { parseImageDataUrl } from "@/lib/receipt-image";

/**
 * Reads a photo of a parts receipt from another store and returns what is on
 * it, so the purchase form can be filled in for the user to check.
 *
 * Nothing is saved here. The AI call runs on blink-server with Blink's AI provider; when that
 * provider cannot read images the server answers 501 `ai_unavailable` and the form stays manual.
 * The result is a suggestion: the user reviews it and `createPartPurchase` stores what they confirm.
 */
export async function scanPartReceipt(imageDataUrl: string): Promise<{ scan: ReceiptScan } | { error: string }> {
  const session = await repairSession();
  if ("error" in session) return { error: session.error };
  if (!parseImageDataUrl(imageDataUrl)) {
    return { error: "That file is not a supported image, or it is too large." };
  }
  try {
    const { scan } = await blinkFetch<{ scan: Record<string, unknown> }>("/pos/repairs/purchases/scan", {
      method: "POST",
      body: { image: imageDataUrl },
    });
    // `date` is a plain YYYY-MM-DD string, not a timestamp.
    return { scan: { ...camelize<ReceiptScan>(scan), date: (scan.date as string | null) ?? null } };
  } catch (error) {
    return actionError(error, "The receipt could not be read. Enter it by hand.");
  }
}
