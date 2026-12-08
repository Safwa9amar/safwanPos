"use server";

import { blinkFetch } from "@/lib/blink/client";
import { asApiError } from "@/lib/blink/catalog-api";
import { requirePermission } from "@/lib/blink/session";
import { parseProductImageDataUrl, toImageErrorCode, type ProductImageErrorCode } from "@/lib/product-image";

export type ProductImageResult = { ok: true; url: string } | { ok: false; code: ProductImageErrorCode; error?: string };

function failure(error: unknown): ProductImageResult {
  const api = asApiError(error);
  if (api) return { ok: false, code: toImageErrorCode(api.code, api.status) };
  if ((error as { name?: string })?.name === "AuthError") return { ok: false, code: "forbidden" };
  console.error(error);
  return { ok: false, code: "failed" };
}

/** Stores a browser-compressed photo (`data:` URL) in Blink's storage via `/merchant/uploads`. */
export async function uploadProductImage(dataUrl: string): Promise<ProductImageResult> {
  try {
    await requirePermission("products_manage");
    const parsed = parseProductImageDataUrl(dataUrl);
    if (!parsed) return { ok: false, code: "too_large" };
    const { url } = await blinkFetch<{ url: string }>("/merchant/uploads", {
      method: "POST",
      body: { base64: parsed.base64, content_type: parsed.contentType, kind: "image" },
    });
    return { ok: true, url };
  } catch (error) {
    return failure(error);
  }
}

/** Has blink-server download an image from a URL (SSRF-guarded) into Blink's storage. */
export async function importProductImageFromUrl(rawUrl: string): Promise<ProductImageResult> {
  try {
    await requirePermission("products_manage");
    const { url } = await blinkFetch<{ url: string }>("/pos/catalog/image-from-url", {
      method: "POST",
      body: { url: rawUrl.trim() },
    });
    return { ok: true, url };
  } catch (error) {
    return failure(error);
  }
}
