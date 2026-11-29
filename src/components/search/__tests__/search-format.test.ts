import { describe, expect, it } from "vitest";

import { fieldLabel, formatPeekValue, statusLabel } from "../search-format";

const dict: Record<string, string> = {
  "search.status.ready": "Ready",
  "search.fields.price": "Price",
};
const t = (k: string) => dict[k] ?? k;
const has = (k: string) => k in dict;

describe("search-format", () => {
  it("translates known statuses and prettifies the rest", () => {
    expect(statusLabel(t, has, "READY")).toBe("Ready");
    expect(statusLabel(t, has, "awaiting_parts_x")).toBe("awaiting parts x");
  });
  it("resolves label keys in any of the three shapes", () => {
    expect(fieldLabel(t, has, "price")).toBe("Price");
    expect(fieldLabel(t, has, "fields.price")).toBe("Price");
    expect(fieldLabel(t, has, "search.fields.price")).toBe("Price");
    expect(fieldLabel(t, has, "search.fields.unknown_thing")).toBe("unknown thing");
  });
  it("formats money, phone, status, empty", () => {
    expect(formatPeekValue({ type: "money", value: 1250 }, "en", t, has).text).toBe("1,250.00 Da");
    expect(formatPeekValue({ type: "money", value: 5 }, "ar", t, has).text).toContain("دج");
    expect(formatPeekValue({ type: "phone", value: "0550 12 34 56" }, "en", t, has)).toMatchObject({
      tel: "tel:0550123456",
      ltr: true,
    });
    expect(formatPeekValue({ type: "status", value: "ready" }, "en", t, has)).toMatchObject({ text: "Ready", chip: true });
    expect(formatPeekValue({ type: "text", value: null }, "en", t, has).text).toBe("—");
  });
  it("formats dates in the locale, passing through junk", () => {
    expect(formatPeekValue({ type: "date", value: "2026-11-30" }, "en", t, has).text).toContain("2026");
    expect(formatPeekValue({ type: "date", value: "soon" }, "en", t, has).text).toBe("soon");
  });
});
