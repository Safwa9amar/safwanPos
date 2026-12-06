import { describe, expect, it } from "vitest";

import { relativeTime } from "@/lib/offline/relative-time";

const now = new Date("2026-12-06T12:00:00Z");
describe("relativeTime", () => {
  it("says a plain 'x ago' in the app language", () => {
    expect(relativeTime("2026-12-06T11:55:00Z", "en", now)).toBe("5 minutes ago");
    expect(relativeTime("2026-12-06T09:00:00Z", "en", now)).toBe("3 hours ago");
    expect(relativeTime("2026-12-04T12:00:00Z", "en", now)).toBe("2 days ago");
    expect(relativeTime("2026-12-06T11:55:00Z", "fr", now)).toMatch(/5 minutes/);
    expect(relativeTime("2026-12-06T11:55:00Z", "ar", now).length).toBeGreaterThan(3);
  });
  it("is calm about the last seconds and unreadable input", () => {
    expect(relativeTime("2026-12-06T11:59:50Z", "en", now)).toBe("now");
    expect(relativeTime("nope", "en", now)).toBe("");
    expect(relativeTime(null, "en", now)).toBe("");
  });
});
