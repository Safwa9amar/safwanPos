import { beforeEach, describe, expect, it } from "vitest";

import { isLocallyLocked, setLocallyLocked } from "@/lib/offline/local-lock";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

describe("local lock", () => {
  it("remembers that the till is on the PIN screen", () => {
    expect(isLocallyLocked()).toBe(false);
    setLocallyLocked(true);
    expect(isLocallyLocked()).toBe(true);
    setLocallyLocked(false);
    expect(isLocallyLocked()).toBe(false);
  });
  it("is not locked where there is no storage (server render)", () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    expect(isLocallyLocked()).toBe(false);
    expect(() => setLocallyLocked(true)).not.toThrow();
  });
});
