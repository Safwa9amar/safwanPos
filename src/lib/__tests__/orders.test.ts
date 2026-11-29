import { describe, expect, it } from "vitest";

import { orderRef, orderStage } from "@/lib/orders";

describe("orderStage", () => {
  it("treats a missing merchant status as waiting for the merchant", () => {
    expect(orderStage("processing", null)).toBe("pending");
    expect(orderStage("searching", "pending")).toBe("pending");
  });
  it("follows the merchant's own progress while the order is open", () => {
    expect(orderStage("searching", "accepted")).toBe("accepted");
    expect(orderStage("searching", "ready")).toBe("ready");
    expect(orderStage("on_the_way", "ready")).toBe("in_delivery");
  });
  it("closed statuses win over the merchant status", () => {
    expect(orderStage("delivered", "ready")).toBe("delivered");
    expect(orderStage("merchant_rejected", "rejected")).toBe("rejected");
    expect(orderStage("canceled", "accepted")).toBe("canceled");
  });
});

describe("orderRef", () => {
  it("matches the merchant app's short reference", () => {
    expect(orderRef("a1b2c3d4-0000-0000-0000-000000000000")).toBe("#A1B2C3");
  });
});
