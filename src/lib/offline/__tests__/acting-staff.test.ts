import { beforeEach, describe, expect, it } from "vitest";

import { applyActingStaff, clearActingStaff, readActingStaff, writeActingStaff } from "@/lib/offline/acting-staff";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

const owner = { id: "u1", name: "hamza", posRole: "owner", role: "ADMIN", storeId: "store-1", staff: null, ownerName: "hamza" } as never;
const amine = { id: "s1", name: "Amine", role: "cashier" as const };

describe("acting staff", () => {
  it("remembers the offline switch for one store only", () => {
    writeActingStaff("store-1", amine);
    expect(readActingStaff("store-1")).toEqual(amine);
    expect(readActingStaff("store-2")).toBeNull();
    clearActingStaff();
    expect(readActingStaff("store-1")).toBeNull();
  });
  it("makes the session look like that staff member", () => {
    const u = applyActingStaff(owner, amine)!;
    expect(u).toMatchObject({ name: "Amine", posRole: "cashier", role: "CASHIER", staff: amine, ownerName: "hamza", storeId: "store-1" });
    expect(applyActingStaff(owner, { ...amine, role: "manager" })!.role).toBe("ADMIN");
    expect(applyActingStaff(owner, { ...amine, role: "repair" })!.role).toBe("PHONE_REPAIR");
  });
  it("changes nothing without a switch, or when the session already is that staff member", () => {
    expect(applyActingStaff(owner, null)).toBe(owner);
    const asAmine = { ...(owner as object), staff: amine, posRole: "cashier" } as never;
    expect(applyActingStaff(asAmine, amine)).toBe(asAmine);
    expect(applyActingStaff(null, amine)).toBeNull();
  });
});
