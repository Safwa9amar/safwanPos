import { describe, expect, it } from "vitest";

import { authMarker, chooseEffectiveUser, preferLocalUser, shouldWriteLastUser, reasonFromApiFailure, shouldCacheShell } from "@/lib/blink/auth-state";

const user = (storeId: string) => ({ id: "u", storeId, name: "x" }) as never;

describe("reasonFromApiFailure", () => {
  it("treats 401/403 and redirects as signed out", () => {
    expect(reasonFromApiFailure({ status: 401 })).toBe("signed_out");
    expect(reasonFromApiFailure({ status: 403 })).toBe("signed_out");
    expect(reasonFromApiFailure({ digest: "NEXT_REDIRECT;replace;/login;307;" })).toBe("signed_out");
  });
  it("treats network, timeout and 5xx as unreachable", () => {
    expect(reasonFromApiFailure({ status: 0, code: "network" })).toBe("unreachable");
    expect(reasonFromApiFailure({ status: 408 })).toBe("unreachable");
    expect(reasonFromApiFailure({ status: 502 })).toBe("unreachable");
    expect(reasonFromApiFailure(new Error("boom"))).toBe("unreachable");
  });
});

describe("chooseEffectiveUser", () => {
  it("prefers the server user", () => {
    const u = user("s1");
    expect(chooseEffectiveUser({ serverUser: u, reason: null, snapshot: user("s1"), storeId: "s1" })).toEqual({ user: u, source: "server" });
  });
  it("is signed out without a reason", () => {
    expect(chooseEffectiveUser({ serverUser: null, reason: "signed_out", snapshot: user("s1"), storeId: "s1" })).toEqual({ user: null, status: "signed_out" });
  });
  it("waits for the snapshot to be read", () => {
    expect(chooseEffectiveUser({ serverUser: null, reason: "unreachable", snapshot: undefined, storeId: "s1" })).toEqual({ user: null, status: "restoring" });
  });
  it("restores the snapshot of the same store", () => {
    const s = user("s1");
    expect(chooseEffectiveUser({ serverUser: null, reason: "unreachable", snapshot: s, storeId: "s1" })).toEqual({ user: s, source: "snapshot" });
  });
  it("never reuses another store's snapshot", () => {
    expect(chooseEffectiveUser({ serverUser: null, reason: "unreachable", snapshot: user("s2"), storeId: "s1" })).toEqual({ user: null, status: "unreachable" });
  });
  it("reports unreachable with no snapshot", () => {
    expect(chooseEffectiveUser({ serverUser: null, reason: "unreachable", snapshot: null, storeId: "s1" })).toEqual({ user: null, status: "unreachable" });
  });
});

describe("shell caching", () => {
  it("caches only signed-in shells", () => {
    expect(shouldCacheShell('<html lang="en" data-auth="ok">')).toBe(true);
    expect(shouldCacheShell('<html lang="en" data-auth="unreachable">')).toBe(false);
    expect(shouldCacheShell('<html lang="en" data-auth="signed-out">')).toBe(false);
    expect(shouldCacheShell("<html>")).toBe(false);
  });
  it("marks the document", () => {
    expect(authMarker({ user: user("s") })).toBe("ok");
    expect(authMarker({ user: null, reason: "unreachable", storeId: "s" })).toBe("unreachable");
    expect(authMarker({ user: null, reason: "signed_out", storeId: null })).toBe("signed-out");
  });
});

describe("stale shell user", () => {
  const owner = { id: "u", storeId: "s1", name: "Owner" } as never;
  const cashier = { id: "u", storeId: "s1", name: "Amine", staff: { id: "c1" } } as never;
  it("offline, a different last-known user of the same store wins over the shell's", () => {
    expect(preferLocalUser({ serverUser: owner, snapshot: cashier, offline: true })).toBe(cashier);
  });
  it("online, or the same person, or another store: the server user stands", () => {
    expect(preferLocalUser({ serverUser: owner, snapshot: cashier, offline: false })).toBe(owner);
    expect(preferLocalUser({ serverUser: cashier, snapshot: cashier, offline: true })).toBe(cashier);
    expect(preferLocalUser({ serverUser: owner, snapshot: { ...(cashier as object), storeId: "s2" } as never, offline: true })).toBe(owner);
    expect(preferLocalUser({ serverUser: owner, snapshot: null, offline: true })).toBe(owner);
  });
  it("the snapshot is only rewritten from a live answer", () => {
    expect(shouldWriteLastUser({ offline: true, snapshot: cashier })).toBe(false);
    expect(shouldWriteLastUser({ offline: true, snapshot: null })).toBe(true);
    expect(shouldWriteLastUser({ offline: false, snapshot: cashier })).toBe(true);
  });
});
