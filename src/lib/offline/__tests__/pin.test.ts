import { createHash, scryptSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { afterWrongPin, lockedForSeconds, verifyPinOffline, PIN_TRIES, PIN_WAIT_MS } from "@/lib/offline/pin";

const serverHash = (pin: string) => {
  const salt = Buffer.from("00112233445566778899aabbccddeeff", "hex");
  return `scrypt$${salt.toString("hex")}$${scryptSync(pin, salt, 32).toString("hex")}`;
};

describe("offline PIN", () => {
  it("accepts the right PIN against a server scrypt hash and refuses a wrong one", async () => {
    const verifier = serverHash("4821");
    expect(await verifyPinOffline("4821", verifier)).toBe(true);
    expect(await verifyPinOffline("4822", verifier)).toBe(false);
  });
  it("still understands the old sha256 hashes", async () => {
    const legacy = createHash("sha256").update("1234").digest("hex");
    expect(await verifyPinOffline("1234", legacy)).toBe(true);
    expect(await verifyPinOffline("1235", legacy)).toBe(false);
  });
  it("refuses a missing or broken verifier, and a PIN that is not 4 to 6 digits", async () => {
    expect(await verifyPinOffline("1234", null)).toBe(false);
    expect(await verifyPinOffline("1234", "scrypt$zz")).toBe(false);
    expect(await verifyPinOffline("12", serverHash("12"))).toBe(false);
    expect(await verifyPinOffline("12a4", serverHash("12a4"))).toBe(false);
  });
  it("after 5 wrong PINs, makes that staff member wait 5 minutes", () => {
    const now = new Date("2026-12-06T10:00:00Z");
    let s = { count: 0, until: null as string | null };
    for (let i = 1; i < PIN_TRIES; i++) {
      s = afterWrongPin(s, now);
      expect(s).toEqual({ count: i, until: null });
    }
    s = afterWrongPin(s, now);
    expect(s).toEqual({ count: 0, until: new Date(now.getTime() + PIN_WAIT_MS).toISOString() });
    expect(lockedForSeconds(s, now)).toBe(300);
    expect(lockedForSeconds(s, new Date(now.getTime() + PIN_WAIT_MS + 1))).toBe(0);
    expect(lockedForSeconds({ count: 2, until: null }, now)).toBe(0);
  });
});
