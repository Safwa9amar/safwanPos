import { describe, expect, it } from "vitest";

import { canSendReminder } from "@/lib/offline/reminder-gate";

describe("canSendReminder", () => {
  it("sends only when Blink is confirmed reachable", () => {
    expect(canSendReminder("online")).toBe(true);
    expect(canSendReminder("offline")).toBe(false);
    expect(canSendReminder("unknown")).toBe(false);
  });
});
