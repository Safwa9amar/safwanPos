import { beforeEach, describe, expect, it, vi } from "vitest";

import { writeActingStaff, readActingStaff } from "@/lib/offline/acting-staff";
import { isLocallyLocked, setLocallyLocked } from "@/lib/offline/local-lock";
import { clearLocalSession, refreshShells } from "@/lib/offline/session";

const store = new Map<string, string>();
const deleted: string[] = [];
beforeEach(() => {
  store.clear();
  deleted.length = 0;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  (globalThis as { caches?: unknown }).caches = { delete: vi.fn(async (name: string) => (deleted.push(name), true)) };
});

describe("clearLocalSession", () => {
  it("drops the cached pages, the acting staff and the lock flag", async () => {
    writeActingStaff("s1", { id: "a", name: "Amine", role: "cashier" });
    setLocallyLocked(true);
    await clearLocalSession();
    expect(deleted).toEqual(["page-shells"]);
    expect(readActingStaff("s1")).toBeNull();
    expect(isLocallyLocked()).toBe(false);
  });

  it("still clears the rest when the cache cannot be deleted", async () => {
    (globalThis as { caches?: unknown }).caches = { delete: async () => { throw new Error("blocked"); } };
    setLocallyLocked(true);
    await expect(clearLocalSession()).resolves.toBeUndefined();
    expect(isLocallyLocked()).toBe(false);
  });
});

describe("refreshShells", () => {
  it("drops the cached shells, then warms new ones", async () => {
    const warm = vi.fn(async () => 3);
    await refreshShells(warm);
    expect(deleted).toEqual(["page-shells"]);
    expect(warm).toHaveBeenCalledTimes(1);
  });
  it("never throws when the cache or the warm-up fails", async () => {
    (globalThis as { caches?: unknown }).caches = { delete: async () => { throw new Error("blocked"); } };
    await expect(refreshShells(async () => { throw new Error("offline"); })).resolves.toBeUndefined();
  });
});
