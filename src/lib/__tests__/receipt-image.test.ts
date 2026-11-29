import { describe, expect, it } from "vitest";
import { MAX_RECEIPT_BYTES, parseImageDataUrl } from "../receipt-image";

describe("parseImageDataUrl", () => {
  it("accepts a JPEG data URL and measures it", () => {
    const parsed = parseImageDataUrl("data:image/jpeg;base64,/9j/4AAQ");
    expect(parsed).toMatchObject({ mimeType: "image/jpeg", base64: "/9j/4AAQ", bytes: 6 });
  });
  it("refuses other types and malformed input", () => {
    expect(parseImageDataUrl("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(parseImageDataUrl("data:text/html;base64,PGh0bWw+")).toBeNull();
    expect(parseImageDataUrl("https://example.com/r.jpg")).toBeNull();
    expect(parseImageDataUrl("data:image/png;base64,not base64!")).toBeNull();
  });
  it("refuses images over the size limit", () => {
    const big = "A".repeat(Math.ceil((MAX_RECEIPT_BYTES * 4) / 3) + 8);
    expect(parseImageDataUrl(`data:image/png;base64,${big}`)).toBeNull();
  });
});
