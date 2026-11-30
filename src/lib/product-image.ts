/**
 * Client + server helpers for product photos (upload / import from URL).
 * Photos are compressed in the browser, then sent as a `data:` URL to a Server
 * Action (Next's body limit is 5 MB, Vercel's ~4.5 MB), which stores them in
 * Blink's storage through `POST /merchant/uploads`.
 */

export const MAX_ORIGINAL_BYTES = 10 * 1024 * 1024;
/** Decoded size ceiling of a compressed photo (a 1600px JPEG/WebP is ~100-600 KB). */
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
export const PICKABLE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"] as const;

export type ProductImageErrorCode =
  | "invalid_type"
  | "too_big_original"
  | "unreadable"
  | "invalid_url"
  | "blocked_host"
  | "too_large"
  | "not_image"
  | "fetch_failed"
  | "timeout"
  | "forbidden"
  | "failed";

const SERVER_CODES = new Set<string>(["invalid_url", "blocked_host", "too_large", "not_image", "fetch_failed", "timeout"]);

/** Maps a blink-server error `code` to one of ours (anything unknown -> `failed`). */
export function toImageErrorCode(code: string | undefined, status?: number): ProductImageErrorCode {
  if (code && SERVER_CODES.has(code)) return code as ProductImageErrorCode;
  if (status === 403) return "forbidden";
  if (status === 413) return "too_large";
  return "failed";
}

/** i18n key (namespace `inventory`) of the inline message for an error code. */
export const imageErrorKey = (code: ProductImageErrorCode) => `inventory.image.error.${code}` as const;

/** Checks a picked file before any work is done; returns an error code or null. */
export function checkPickedFile(file: { type: string; size: number }): ProductImageErrorCode | null {
  if (!(PICKABLE_TYPES as readonly string[]).includes(file.type)) return "invalid_type";
  if (file.size > MAX_ORIGINAL_BYTES) return "too_big_original";
  return null;
}

/** Client-side URL pre-check (the server is the real guard): https only. */
export function checkImageUrl(raw: string): ProductImageErrorCode | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === "https:" && u.hostname ? null : "invalid_url";
  } catch {
    return "invalid_url";
  }
}

export interface ParsedUpload {
  contentType: "image/jpeg" | "image/png" | "image/webp";
  base64: string;
  bytes: number;
}

/** Validates a `data:` URL produced by `compressImage`; null when unsupported or over the size cap. */
export function parseProductImageDataUrl(dataUrl: string): ParsedUpload | null {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!m) return null;
  const base64 = m[2];
  const pad = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const bytes = (base64.length * 3) / 4 - pad;
  if (bytes <= 0 || bytes > MAX_UPLOAD_BYTES) return null;
  return { contentType: m[1] as ParsedUpload["contentType"], base64, bytes };
}

/** Which output the browser should encode: keep transparency for PNG/WebP/GIF inputs. */
export const outputTypeFor = (inputType: string): "image/jpeg" | "image/webp" =>
  inputType === "image/jpeg" ? "image/jpeg" : "image/webp";
