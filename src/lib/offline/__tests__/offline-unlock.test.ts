import { describe, expect, it } from "vitest";

import { offlineLockNeedsWarning, offlineOwnerState, ownerCanUnlockOffline } from "@/lib/offline/offline-unlock";

describe("owner offline unlock", () => {
  it("needs the verifier from the server", () => {
    expect(ownerCanUnlockOffline({ owner_pin_verifier: "scrypt$aa$bb" })).toBe(true);
    expect(ownerCanUnlockOffline({ owner_pin_verifier: null })).toBe(false);
    expect(ownerCanUnlockOffline({})).toBe(false); // a row pulled before the field existed
    expect(ownerCanUnlockOffline(undefined)).toBe(false);
    expect(offlineOwnerState({ owner_pin_verifier: "x" })).toBe("ready");
    expect(offlineOwnerState(null)).toBe("needs_pin_set");
  });
});

describe("offlineLockNeedsWarning", () => {
  it("does not warn when an owner till PIN exists", () => {
    expect(offlineLockNeedsWarning({ ownerVerifier: true, staffWithVerifier: 0, currentIsStaff: false })).toBe(false);
    expect(offlineLockNeedsWarning({ ownerVerifier: true, staffWithVerifier: 0, currentIsStaff: true })).toBe(false);
  });
  it("does not warn when staff can unlock and the person locking is staff", () => {
    expect(offlineLockNeedsWarning({ ownerVerifier: false, staffWithVerifier: 2, currentIsStaff: true })).toBe(false);
  });
  it("warns the owner with no till PIN, and anyone when no staff has a PIN here", () => {
    expect(offlineLockNeedsWarning({ ownerVerifier: false, staffWithVerifier: 2, currentIsStaff: false })).toBe(true);
    expect(offlineLockNeedsWarning({ ownerVerifier: false, staffWithVerifier: 0, currentIsStaff: true })).toBe(true);
    expect(offlineLockNeedsWarning({ ownerVerifier: false, staffWithVerifier: 0, currentIsStaff: false })).toBe(true);
  });
});
