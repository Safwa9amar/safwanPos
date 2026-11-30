import { describe, expect, it } from "vitest";
import {
  checkImageUrl,
  checkPickedFile,
  imageErrorKey,
  MAX_ORIGINAL_BYTES,
  MAX_UPLOAD_BYTES,
  outputTypeFor,
  parseProductImageDataUrl,
  toImageErrorCode,
} from "../product-image";

describe("checkPickedFile", () => {
  it("accepts supported images", () => {
    expect(checkPickedFile({ type: "image/png", size: 1000 })).toBeNull();
    expect(checkPickedFile({ type: "image/avif", size: MAX_ORIGINAL_BYTES })).toBeNull();
  });
  it("rejects other types and >10 MB", () => {
    expect(checkPickedFile({ type: "application/pdf", size: 10 })).toBe("invalid_type");
    expect(checkPickedFile({ type: "image/svg+xml", size: 10 })).toBe("invalid_type");
    expect(checkPickedFile({ type: "image/jpeg", size: MAX_ORIGINAL_BYTES + 1 })).toBe("too_big_original");
  });
});

describe("checkImageUrl", () => {
  it("requires a valid https URL", () => {
    expect(checkImageUrl(" https://a.com/x.jpg ")).toBeNull();
    for (const u of ["http://a.com/x.jpg", "a.com/x.jpg", "", "javascript:alert(1)"]) expect(checkImageUrl(u)).toBe("invalid_url");
  });
});

describe("parseProductImageDataUrl", () => {
  const b64 = (n: number) => Buffer.alloc(n, 1).toString("base64");
  it("parses jpeg/png/webp data URLs", () => {
    const p = parseProductImageDataUrl(`data:image/webp;base64,${b64(300)}`);
    expect(p).toMatchObject({ contentType: "image/webp", bytes: 300 });
  });
  it("rejects other types, junk and oversize", () => {
    expect(parseProductImageDataUrl(`data:image/gif;base64,${b64(30)}`)).toBeNull();
    expect(parseProductImageDataUrl(`data:text/html;base64,${b64(30)}`)).toBeNull();
    expect(parseProductImageDataUrl("data:image/png;base64,@@@")).toBeNull();
    expect(parseProductImageDataUrl(`data:image/jpeg;base64,${b64(MAX_UPLOAD_BYTES + 10)}`)).toBeNull();
    expect(parseProductImageDataUrl("data:image/jpeg;base64,")).toBeNull();
  });
});

describe("toImageErrorCode", () => {
  it("passes through server codes and maps statuses", () => {
    for (const c of ["invalid_url", "blocked_host", "too_large", "not_image", "fetch_failed", "timeout"]) expect(toImageErrorCode(c, 400)).toBe(c);
    expect(toImageErrorCode(undefined, 403)).toBe("forbidden");
    expect(toImageErrorCode(undefined, 413)).toBe("too_large");
    expect(toImageErrorCode("weird", 500)).toBe("failed");
  });
  it("builds i18n keys", () => expect(imageErrorKey("not_image")).toBe("inventory.image.error.not_image"));
});

describe("outputTypeFor", () => {
  it("keeps JPEG as JPEG, everything else as WebP (alpha-safe)", () => {
    expect(outputTypeFor("image/jpeg")).toBe("image/jpeg");
    expect(outputTypeFor("image/png")).toBe("image/webp");
  });
});
