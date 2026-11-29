/**
 * Receipt photos arrive from the browser as `data:` URLs. They are resized to
 * a JPEG on the device before upload (see `compressImage`), so anything much
 * bigger than that, or not an image, is refused before it reaches Gemini or
 * the database.
 */

export const RECEIPT_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Decoded size ceiling. A 1600px JPEG receipt is typically 150-400 KB. */
export const MAX_RECEIPT_BYTES = 3 * 1024 * 1024;

export interface ParsedImage {
  mimeType: (typeof RECEIPT_MIME_TYPES)[number];
  base64: string;
  bytes: number;
}

export function parseImageDataUrl(dataUrl: string): ParsedImage | null {
  const match = /^data:(image\/[a-z+]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!match) return null;
  const mimeType = match[1] as ParsedImage["mimeType"];
  if (!(RECEIPT_MIME_TYPES as readonly string[]).includes(mimeType)) return null;
  const base64 = match[2];
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const bytes = (base64.length * 3) / 4 - padding;
  if (bytes <= 0 || bytes > MAX_RECEIPT_BYTES) return null;
  return { mimeType, base64, bytes };
}
