import { describe, expect, it } from "vitest";

import { mustReauthenticate } from "@/lib/offline/reconcile";

const amine = { kind: "staff" as const, staff: { id: "s1", name: "Amine", role: "cashier" as const } };
const owner = { kind: "owner" as const };

describe("mustReauthenticate", () => {
  it("asks for the PIN again when the till is online and someone else unlocked it offline", () => {
    expect(mustReauthenticate({ connectivity: "online", sessionStaffId: null, acting: amine })).toBe(true);
    expect(mustReauthenticate({ connectivity: "online", sessionStaffId: "s2", acting: amine })).toBe(true);
  });
  it("does nothing while offline, without a switch, or when the session already is that person", () => {
    expect(mustReauthenticate({ connectivity: "offline", sessionStaffId: null, acting: amine })).toBe(false);
    expect(mustReauthenticate({ connectivity: "unknown", sessionStaffId: null, acting: amine })).toBe(false);
    expect(mustReauthenticate({ connectivity: "online", sessionStaffId: null, acting: null })).toBe(false);
    expect(mustReauthenticate({ connectivity: "online", sessionStaffId: "s1", acting: amine })).toBe(false);
  });
  it("owner acting: asks for the PIN again only while the server session is a staff session", () => {
    expect(mustReauthenticate({ connectivity: "online", sessionStaffId: "s1", acting: owner })).toBe(true);
    expect(mustReauthenticate({ connectivity: "online", sessionStaffId: null, acting: owner })).toBe(false);
    expect(mustReauthenticate({ connectivity: "offline", sessionStaffId: "s1", acting: owner })).toBe(false);
    expect(mustReauthenticate({ connectivity: "unknown", sessionStaffId: "s1", acting: owner })).toBe(false);
  });
});
