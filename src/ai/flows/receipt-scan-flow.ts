'use server';
/**
 * Reads a photo of a parts receipt from another store and returns what is on
 * it, so the purchase form can be filled in for the user to check.
 *
 * Nothing is saved here. The result is a suggestion: the user reviews it and
 * `createPartPurchase` stores what they confirm.
 */

import { z } from 'zod';

import { ai } from '@/ai/genkit';
import { getSession } from '@/lib/auth';
import { isAiConfigured } from '@/lib/env';
import { RATE_LIMITS, rateLimit } from '@/lib/rate-limit';
import { parseImageDataUrl } from '@/lib/receipt-image';

const ReceiptScanSchema = z.object({
  isReceipt: z
    .boolean()
    .describe('False if the image is not a purchase receipt or invoice.'),
  storeName: z.string().nullable().describe('Name of the store that issued the receipt.'),
  storePhone: z.string().nullable().describe('Phone number printed on the receipt, if any.'),
  receiptNumber: z.string().nullable().describe('Receipt / invoice / bon number, if any.'),
  date: z
    .string()
    .nullable()
    .describe('Purchase date as YYYY-MM-DD, or null if not legible.'),
  items: z
    .array(
      z.object({
        description: z.string().describe('What was bought, e.g. "iPhone 11 LCD screen".'),
        quantity: z.number().describe('Quantity; 1 if not stated.'),
        unitPrice: z.number().describe('Price of ONE unit, as a plain number.'),
      })
    )
    .describe('Every line item on the receipt.'),
  total: z.number().nullable().describe('Grand total printed on the receipt.'),
  amountPaid: z
    .number()
    .nullable()
    .describe('Amount marked as paid (versement / payé / مدفوع), if shown. Null if not shown.'),
});

export type ReceiptScan = z.infer<typeof ReceiptScanSchema>;

const PROMPT = `You are reading a photo of a receipt from a phone parts / electronics store.
Receipts may be printed or handwritten, in French, Arabic or English, with amounts in Algerian dinars (DA / DZD).
Extract the store, the receipt number, the date, every line item and the total.
- Amounts are plain numbers without currency or thousands separators ("1 500,00 DA" is 1500).
- Dates are day-first (18/09/2026 is 2026-09-18).
- If a quantity is missing use 1. If only a line total is shown, divide it by the quantity for unitPrice.
- Do not invent values: use null for anything you cannot read.
- If the image is not a receipt, set isReceipt to false and leave the rest empty.`;

export async function scanPartReceipt(
  imageDataUrl: string
): Promise<{ scan: ReceiptScan } | { error: string }> {
  const session = await getSession();
  if (!session) return { error: 'You are not signed in.' };
  if (!['ADMIN', 'PHONE_REPAIR'].includes(session.role)) {
    return { error: 'You do not have access to repairs.' };
  }
  if (!isAiConfigured) {
    return { error: 'Receipt scanning is unavailable: the server has no GEMINI_API_KEY configured.' };
  }
  if (!parseImageDataUrl(imageDataUrl)) {
    return { error: 'That file is not a supported image, or it is too large.' };
  }

  const limit = rateLimit(
    `ai:receipt-scan:user:${session.id}`,
    RATE_LIMITS.AI_RECEIPT_SCAN_PER_USER
  );
  if (!limit.ok) {
    return { error: `Too many scans. Please wait ${limit.retryAfterSeconds}s and try again.` };
  }

  try {
    const output = await generateWithRetry(imageDataUrl);
    if (!output) return { error: 'The receipt could not be read. Enter it by hand.' };
    if (!output.isReceipt) return { error: 'This does not look like a receipt.' };
    return { scan: output };
  } catch (error) {
    console.error('Receipt scan failed:', error);
    return { error: 'The receipt could not be read. Enter it by hand.' };
  }
}

/**
 * Gemini sometimes answers 503 "high demand" or 429 for a few seconds. Those
 * are retried, then tried once on the lighter model, before giving up; any
 * other error fails straight away.
 */
const MODELS = ['googleai/gemini-2.5-flash', 'googleai/gemini-2.5-flash', 'googleai/gemini-2.5-flash-lite'];

async function generateWithRetry(imageDataUrl: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      const { output } = await ai.generate({
        model: MODELS[attempt],
        prompt: [{ media: { url: imageDataUrl } }, { text: PROMPT }],
        output: { schema: ReceiptScanSchema },
      });
      return output;
    } catch (error) {
      const transient = /\b(503|429)\b|high demand|overloaded|unavailable/i.test(String(error));
      if (!transient || attempt >= MODELS.length - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
}
